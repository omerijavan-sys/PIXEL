import { Capacitor } from "@capacitor/core";

/**
 * The voices of the device someone is watching on. Browsers have speechSynthesis; the Android apps' WebView doesn't,
 * so there Android's own text-to-speech is used.
 */
const native = () => Capacitor.isNativePlatform();
/** Names devices use for languages PIXEL calls something else. */
const OTHER_NAMES: Record<string, string[]> = { no: ["nb", "nn"], fil: ["tl"], he: ["iw"], id: ["in"], "zh-CN": ["cmn-hans-cn", "zh-hans", "cmn"], "zh-TW": ["cmn-hant-tw", "zh-hant"], "zh-HK": ["yue-hant-hk", "yue"], ku: ["kmr"], ckb: ["ckb"] };

/** The device's tag that fits a language best, or null when it has no voice for it. */
export function bestTag(code: string, tags: string[]): string | null {
  const plain = (tag: string) => tag.toLowerCase().replace(/_/g, "-");
  const wanted = [code, ...(OTHER_NAMES[code] ?? [])].map(plain);
  const exact = wanted.flatMap((want) => tags.filter((tag) => plain(tag) === want))[0];
  if (exact) return exact;
  const longer = wanted.flatMap((want) => tags.filter((tag) => plain(tag).startsWith(`${want}-`)))[0];
  if (longer) return longer;
  // Portuguese from Brazil will do for Portugal, but Mandarin won't do for Cantonese.
  const base = plain(code).split("-")[0];
  return base === "zh" ? null : tags.find((tag) => plain(tag).split("-")[0] === base) ?? null;
}

let known: Promise<string[]> | undefined;
export function voiceTags(): Promise<string[]> {
  known ??= load().then((tags) => { if (!tags.length) known = undefined; return tags; });
  return known;
}
async function load(): Promise<string[]> {
  try {
    if (native()) return (await (await import("@capacitor-community/text-to-speech")).TextToSpeech.getSupportedLanguages()).languages;
    if (!("speechSynthesis" in window)) return [];
    const now = () => speechSynthesis.getVoices().map((voice) => voice.lang);
    if (now().length) return now();
    // Chrome fetches the list only after the first time it is asked.
    await new Promise<void>((done) => { speechSynthesis.addEventListener("voiceschanged", () => done(), { once: true }); setTimeout(done, 1500); });
    return now();
  } catch (error) {
    console.error("[speaker] Could not list the voices", error);
    return [];
  }
}

/** Android doesn't always answer for words that were cut off, so stopping also ends the wait. */
let release = () => {};

/** Says something, and finishes when it is said, stopped or refused. */
export async function say(text: string, tag: string, rate: number): Promise<void> {
  if (native()) {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    await Promise.race([TextToSpeech.speak({ text, lang: tag, rate, volume: 1 }).catch(() => undefined), new Promise<void>((done) => { release = done; })]);
    return;
  }
  await new Promise<void>((done) => {
    release = done;
    const words = new SpeechSynthesisUtterance(text);
    words.lang = tag;
    words.rate = rate;
    // Voices on the device start at once; ones from the internet can lag behind the picture.
    const voices = speechSynthesis.getVoices().filter((voice) => voice.lang === tag);
    words.voice = voices.find((voice) => voice.localService) ?? voices[0] ?? null;
    words.onend = words.onerror = () => done();
    speechSynthesis.speak(words);
  });
}
export function hush() {
  if (native()) void import("@capacitor-community/text-to-speech").then(({ TextToSpeech }) => TextToSpeech.stop()).catch(() => undefined);
  else if ("speechSynthesis" in window) speechSynthesis.cancel();
  release();
}
