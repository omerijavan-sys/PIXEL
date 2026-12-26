import { describe, expect, test } from "bun:test";
import { byArtist, interleave, pickArtist, toSong, SHELVES } from "./shelves";

const t = (id: number, title: string, artist: string, extra: Record<string, unknown> = {}) =>
  ({ type: "track", id, title, title_short: title, readable: true, duration: 200, artist: { name: artist }, album: { cover_medium: "c.jpg" }, ...extra });

describe("pixel-music shelves", () => {
  test("toSong keeps what Music Hub shows and skips songs Deezer can't serve", () => {
    expect(toSong(t(1, "Melanin", "Sauti Sol"))).toEqual({ id: "dz:1", title: "Melanin", artist: "Sauti Sol", art: "c.jpg", duration: 200 });
    expect(toSong(t(2, "X", "Y", { readable: false }))).toBeNull();
    expect(toSong({ type: "album", id: 3, title: "A" })).toBeNull();
  });

  test("byArtist drops songs that only feature the artist", () => {
    const items = [t(1, "Time Flies", "Burna Boy"), t(2, "Melanin", "Sauti Sol"), t(3, "Suzanna", "sauti sol")];
    expect(byArtist(items, "Sauti Sol", 3).map((s) => s.title)).toEqual(["Melanin", "Suzanna"]);
  });

  test("pickArtist takes the artist whose name matches, ignoring case and spacing", () => {
    const found = [{ type: "artist", id: 9, name: "Nviiri" }, { type: "artist", id: 7, name: "Nviiri The Storyteller" }];
    expect(pickArtist(found, "Nviiri the Storyteller")).toBe(7);
    expect(pickArtist(found, "Someone Else")).toBeNull();
  });

  test("interleave takes one song per artist in turn and drops repeats", () => {
    const a = [toSong(t(1, "A1", "A"))!, toSong(t(2, "A2", "A"))!];
    const b = [toSong(t(3, "B1", "B"))!, toSong(t(4, "A1", "A"))!];
    expect(interleave([a, b]).map((s) => s.title)).toEqual(["A1", "B1", "A2"]);
  });

  test("every shelf has a source", () => {
    for (const s of SHELVES) expect(Boolean(s.chart || s.query || s.artists?.length)).toBe(true);
    expect(new Set(SHELVES.map((s) => s.id)).size).toBe(SHELVES.length);
  });
});

import { mainArtist, mixList } from "./shelves";
describe("track mix", () => {
  test("mainArtist keeps the first name in a credit", () => {
    expect(mainArtist("Luis Fonsi ft. Daddy Yankee")).toBe("Luis Fonsi");
    expect(mainArtist("Rema & Selena Gomez")).toBe("Rema");
    expect(mainArtist("Wizkid feat. Tems")).toBe("Wizkid");
    expect(mainArtist("Sauti Sol")).toBe("Sauti Sol");
  });
  test("mixList starts with the seed and drops repeats", () => {
    const a = { id: "dz:1", title: "Melanin", artist: "Sauti Sol", art: null, duration: 1 };
    const b = { id: "dz:2", title: "Suzanna", artist: "Sauti Sol", art: null, duration: 1 };
    expect(mixList(a, [b, { ...a, id: "dz:3" }]).map((s) => s.id)).toEqual(["dz:1", "dz:2"]);
  });
});
