// Takes only the sound out of a video, without decoding anything, so long videos fit what Groq accepts.
// Knows MP4 and MOV (whole or in fragments, as phones and browsers write them) and WebM.

/** Reads parts of a file; the function hands in one that fetches ranges. */
export type Read = (offset: number, length: number) => Promise<Uint8Array>;
export interface Sound { bytes: Uint8Array; type: string; name: string }

const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 2 ** 32 + u32(b, o + 4);
const four = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const be32 = (...values: number[]) => { const out = new Uint8Array(values.length * 4); values.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v)); return out; };
export function join(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** Keeps the last few megabytes read, because a video is read in many small steps from start to end. */
export function windowed(read: Read, size: number, windowSize = 4 * 1024 * 1024): Read {
  let from = 0;
  let held = new Uint8Array(0);
  return async (offset, length) => {
    const end = Math.min(size, offset + length);
    if (offset >= end) return new Uint8Array(0);
    if (offset < from || end > from + held.length) { held = await read(offset, Math.min(size - offset, Math.max(length, windowSize))); from = offset; }
    return held.subarray(offset - from, end - from);
  };
}

// ── MP4 ──
interface Box { type: string; start: number; body: number; end: number }
function boxes(b: Uint8Array, start: number, end: number): Box[] {
  const found: Box[] = [];
  for (let at = start; at + 8 <= end;) {
    let size = u32(b, at), body = at + 8;
    if (size === 1) { size = u64(b, at + 8); body += 8; } else if (size === 0) size = end - at;
    if (size < body - at || at + size > end) break;
    found.push({ type: four(b, at + 4), start: at, body, end: at + size });
    at += size;
  }
  return found;
}
const child = (b: Uint8Array, box: Box | undefined, ...path: string[]): Box | undefined => path.reduce<Box | undefined>((at, type) => at && boxes(b, at.body, at.end).find((next) => next.type === type), box);
const box = (type: string, ...parts: Uint8Array[]) => { const body = join(parts); return join([be32(body.length + 8), new TextEncoder().encode(type), body]); };

interface Track { id: number; scale: number; keep: { tkhd: Uint8Array; hdlr: Uint8Array; smhd: Uint8Array; dinf: Uint8Array; stsd: Uint8Array }; defaults: { duration: number; size: number } }
const MAX_SAMPLES = 400_000;

async function mp4Sound(read: Read, size: number, maxSeconds: number): Promise<Sound | null> {
  let ftyp = new Uint8Array(0);
  let track: Track | null = null;
  const pieces: { offset: number; length: number }[] = [];
  const sizes: number[] = [];
  const durations: number[] = [];
  const add = (offset: number, length: number, duration: number) => {
    const last = pieces[pieces.length - 1];
    if (last && last.offset + last.length === offset) last.length += length; else pieces.push({ offset, length });
    sizes.push(length);
    durations.push(duration);
    if (sizes.length > MAX_SAMPLES) throw new Error("Too many samples");
  };

  for (let at = 0; at + 8 <= size;) {
    const head = await read(at, 16);
    let length = u32(head, 0);
    const type = four(head, 4);
    if (length === 1) length = u64(head, 8); else if (length === 0) length = size - at;
    if (length < 8) throw new Error("Not a whole MP4");
    if (type === "ftyp") ftyp = (await read(at, length)).slice();
    if (type === "moov") {
      const b = (await read(at, length)).slice();
      const moov = boxes(b, 0, b.length)[0];
      const trak = moov && boxes(b, moov.body, moov.end).find((t) => t.type === "trak" && (() => { const h = child(b, t, "mdia", "hdlr"); return h && four(b, h.body + 8) === "soun"; })());
      if (!trak) return null; // a video without sound
      const part = (...path: string[]) => { const found = child(b, trak, ...path); if (!found) throw new Error(`No ${path[path.length - 1]}`); return found; };
      const whole = (found: Box) => b.slice(found.start, found.end);
      const tkhd = part("tkhd"), mdhd = part("mdia", "mdhd"), stbl = part("mdia", "minf", "stbl");
      const id = u32(b, tkhd.body + (b[tkhd.body] === 1 ? 20 : 12));
      const trex = boxes(b, moov.body, moov.end).filter((x) => x.type === "mvex").flatMap((x) => boxes(b, x.body, x.end)).find((x) => x.type === "trex" && u32(b, x.body + 4) === id);
      track = {
        id, scale: u32(b, mdhd.body + (b[mdhd.body] === 1 ? 20 : 12)),
        keep: { tkhd: whole(tkhd), hdlr: whole(part("mdia", "hdlr")), smhd: whole(part("mdia", "minf", "smhd")), dinf: whole(part("mdia", "minf", "dinf")), stsd: whole(child(b, stbl, "stsd")!) },
        defaults: { duration: trex ? u32(b, trex.body + 12) : 0, size: trex ? u32(b, trex.body + 16) : 0 },
      };
      // The samples listed here; in a fragmented file there are none, and they come with each moof.
      const stsz = child(b, stbl, "stsz"), stsc = child(b, stbl, "stsc"), stts = child(b, stbl, "stts"), stco = child(b, stbl, "stco"), co64 = child(b, stbl, "co64");
      const chunks = stco ?? co64;
      if (stsz && stsc && stts && chunks) {
        const same = u32(b, stsz.body + 4), count = u32(b, stsz.body + 8);
        if (count > MAX_SAMPLES) throw new Error("Too many samples");
        const lasts: number[] = [];
        for (let i = 0, n = u32(b, stts.body + 4); i < n; i++) for (let k = u32(b, stts.body + 8 + i * 8); k > 0 && lasts.length < count; k--) lasts.push(u32(b, stts.body + 12 + i * 8));
        const runs = u32(b, stsc.body + 4), chunkCount = u32(b, chunks.body + 4);
        let sample = 0;
        for (let run = 0; run < runs; run++) {
          const first = u32(b, stsc.body + 8 + run * 12), each = u32(b, stsc.body + 12 + run * 12);
          const next = run + 1 < runs ? u32(b, stsc.body + 20 + run * 12) : chunkCount + 1;
          for (let chunk = first; chunk < next && chunk <= chunkCount; chunk++) {
            let offset = co64 && !stco ? u64(b, chunks.body + 8 + (chunk - 1) * 8) : u32(b, chunks.body + 8 + (chunk - 1) * 4);
            for (let i = 0; i < each && sample < count; i++, sample++) {
              const bytes = same || u32(b, stsz.body + 12 + sample * 4);
              add(offset, bytes, lasts[sample] ?? 0);
              offset += bytes;
            }
          }
        }
      }
    }
    if (type === "moof" && track) {
      const b = (await read(at, length)).slice();
      for (const traf of boxes(b, 8, b.length).filter((x) => x.type === "traf")) {
        const tfhd = child(b, traf, "tfhd");
        if (!tfhd || u32(b, tfhd.body + 4) !== track.id) continue;
        const flags = u32(b, tfhd.body) & 0xffffff;
        let p = tfhd.body + 8, base = at, duration = track.defaults.duration, bytes = track.defaults.size;
        if (flags & 1) { base = u64(b, p); p += 8; }
        if (flags & 2) p += 4;
        if (flags & 8) { duration = u32(b, p); p += 4; }
        if (flags & 16) bytes = u32(b, p);
        let offset = base;
        for (const trun of boxes(b, traf.body, traf.end).filter((x) => x.type === "trun")) {
          const f = u32(b, trun.body) & 0xffffff, count = u32(b, trun.body + 4);
          let q = trun.body + 8;
          if (f & 1) { offset = base + (u32(b, q) | 0); q += 4; }
          if (f & 4) q += 4;
          for (let i = 0; i < count; i++) {
            let d = duration, s = bytes;
            if (f & 0x100) { d = u32(b, q); q += 4; }
            if (f & 0x200) { s = u32(b, q); q += 4; }
            if (f & 0x400) q += 4;
            if (f & 0x800) q += 4;
            add(offset, s, d);
            offset += s;
          }
        }
      }
    }
    at += length;
  }
  if (!track) throw new Error("No list of tracks");
  if (!sizes.length) return null;
  const total = durations.reduce((sum, d) => sum + d, 0);
  if (track.scale && total / track.scale > maxSeconds) throw new TooLong();

  const data: Uint8Array[] = [];
  for (const { offset, length } of pieces) data.push((await read(offset, length)).slice());
  const stts: number[] = [];
  for (const d of durations) { if (stts.length && stts[stts.length - 1] === d) stts[stts.length - 2]++; else stts.push(1, d); }
  const movie = (start: number) => box("moov",
    box("mvhd", be32(0, 0, 0, track!.scale, total, 0x10000, 0x1000000, 0, 0, 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, 0, 0, 0, 0, 0, 0, track!.id + 1)),
    box("trak", track!.keep.tkhd, box("mdia", box("mdhd", be32(0, 0, 0, track!.scale, total, 0x55c40000)), track!.keep.hdlr,
      box("minf", track!.keep.smhd, track!.keep.dinf, box("stbl", track!.keep.stsd, box("stts", be32(0, stts.length / 2), numbers(stts)),
        box("stsc", be32(0, 1, 1, sizes.length, 1)), box("stsz", join([be32(0, 0, sizes.length), numbers(sizes)])), box("stco", be32(0, 1, start)))))));
  const start = ftyp.length + movie(0).length + 8;
  return { bytes: join([ftyp, movie(start), be32(data.reduce((sum, d) => sum + d.length, 8)), new TextEncoder().encode("mdat"), ...data]), type: "audio/mp4", name: "sound.m4a" };
}
/** Like be32, for lists too long to pass as arguments. */
const numbers = (values: number[]) => { const out = new Uint8Array(values.length * 4); const view = new DataView(out.buffer); values.forEach((v, i) => view.setUint32(i * 4, v)); return out; };

export class TooLong extends Error {}

// ── WebM ──
const SEGMENT = 0x18538067, INFO = 0x1549a966, TRACKS = 0x1654ae6b, CLUSTER = 0x1f43b675;
/** One element's id, size (null when the writer didn't know it yet) and header length. */
function element(b: Uint8Array, o: number) {
  let idLength = 1;
  while (idLength <= 4 && !(b[o] & (0x80 >> (idLength - 1)))) idLength++;
  let id = 0;
  for (let i = 0; i < idLength; i++) id = id * 256 + b[o + i];
  let sizeLength = 1;
  while (sizeLength <= 8 && !(b[o + idLength] & (0x80 >> (sizeLength - 1)))) sizeLength++;
  let size = b[o + idLength] & (0xff >> sizeLength), unknown = size === (0xff >> sizeLength);
  for (let i = 1; i < sizeLength; i++) { const next = b[o + idLength + i]; size = size * 256 + next; unknown &&= next === 0xff; }
  return { id, size: unknown ? null : size, head: idLength + sizeLength };
}
const ebml = (id: number, body: Uint8Array) => join([be32(id), Uint8Array.of(0x08), be32(body.length), body]);

async function webmSound(read: Read, size: number, maxSeconds: number): Promise<Sound | null> {
  const head = element(await read(0, 16), 0);
  const parts: Uint8Array[] = [(await read(0, head.head + (head.size ?? 0))).slice(), be32(SEGMENT), Uint8Array.of(0x01, 255, 255, 255, 255, 255, 255, 255)];
  let audio = -1, scale = 1_000_000, blocks: Uint8Array[] = [], at = head.head + (head.size ?? 0), time = 0;
  const flush = () => { if (blocks.length) parts.push(ebml(CLUSTER, join(blocks))); blocks = []; };
  while (at + 2 < size) {
    const el = element(await read(at, 16), 0), body = at + el.head;
    if (el.id === SEGMENT) { at = body; continue; }
    if (el.id === CLUSTER) { flush(); at = body; continue; }
    if (el.size === null) throw new Error("Unknown size");
    const all = async () => (await read(at, el.head + el.size!)).slice();
    if (el.id === INFO) {
      const b = await all(); parts.push(b);
      for (let o = el.head; o < b.length;) { const e = element(b, o); if (e.id === 0x2ad7b1) { scale = 0; for (let i = 0; i < e.size!; i++) scale = scale * 256 + b[o + e.head + i]; } o += e.head + (e.size ?? b.length); }
    } else if (el.id === TRACKS) {
      const b = await all(), kept: Uint8Array[] = [];
      for (let o = el.head; o < b.length;) {
        const entry = element(b, o), end = o + entry.head + (entry.size ?? 0);
        let number = 0, kind = 0;
        for (let i = o + entry.head; i < end;) { const e = element(b, i); if (e.id === 0xd7) number = b[i + e.head]; if (e.id === 0x83) kind = b[i + e.head]; i += e.head + (e.size ?? 0); }
        if (kind === 2 && audio < 0) { audio = number; kept.push(b.slice(o, end)); }
        o = end;
      }
      if (audio < 0) return null;
      parts.push(ebml(TRACKS, join(kept)));
    } else if (el.id === 0xe7) {
      const b = await all(); time = 0; for (let i = el.head; i < b.length; i++) time = time * 256 + b[i];
      if ((time * scale) / 1e9 > maxSeconds) throw new TooLong();
      blocks.push(b);
    } else if (el.id === 0xa3 && (await read(body, 1))[0] === (0x80 | audio)) blocks.push(await all());
    else if (el.id === 0xa0) { const b = await all(); const inner = element(b, el.head); if (inner.id === 0xa1 && b[el.head + inner.head] === (0x80 | audio)) blocks.push(b); }
    at = body + el.size;
  }
  flush();
  return audio < 0 ? null : { bytes: join(parts), type: "audio/webm", name: "sound.webm" };
}

/** The sound of a video as a small audio file, or null when it has none. Throws TooLong past `maxSeconds`. */
export async function soundOf(read: Read, size: number, maxSeconds: number): Promise<Sound | null> {
  const start = await read(0, 12);
  if (u32(start, 0) === 0x1a45dfa3) return await webmSound(read, size, maxSeconds);
  return await mp4Sound(read, size, maxSeconds);
}
