import { expect, test } from "bun:test";
import { soundOf, TooLong, windowed, type Read } from "./audio";
import { alreadyIn, heardLines, languageName, readAnswer } from "./lines";

const file = (name: string) => Bun.file(new URL(`./samples/${name}`, import.meta.url)).bytes();
const reader = (bytes: Uint8Array): Read => async (from, length) => bytes.slice(from, from + length);

for (const name of ["whole.mp4", "fragments.mp4", "video.webm"]) {
  test(`the sound comes out of ${name}, without the picture`, async () => {
    const bytes = await file(name);
    const sound = await soundOf(windowed(reader(bytes), bytes.length, 4096), bytes.length, 60);
    expect(sound!.bytes.length).toBeGreaterThan(1000);
    expect(sound!.bytes.length).toBeLessThan(bytes.length);
    const text = new TextDecoder("latin1").decode(sound!.bytes);
    expect(text.includes("vide") || text.includes("V_VP8")).toBe(false);
  });
}
test("a video without sound, a long one and something else", async () => {
  const silent = await file("silent.mp4"), whole = await file("whole.mp4");
  expect(await soundOf(reader(silent), silent.length, 60)).toBeNull();
  await expect(soundOf(reader(whole), whole.length, 0.5)).rejects.toBeInstanceOf(TooLong);
  await expect(soundOf(reader(new Uint8Array(100)), 100, 60)).rejects.toThrow();
});
test("only real speech is kept", () => {
  expect(heardLines([
    { start: 0, end: 1.234, text: " Hello there ", no_speech_prob: 0.1 }, { start: 1, end: 2, text: "Thank you." }, { start: 2, end: 3, text: "♪ ♪" },
    { start: 3, end: 4, text: "noise", no_speech_prob: 0.9, avg_logprob: -1 }, { start: 5, end: 5, text: "no time" },
  ])).toEqual([{ s: 0, e: 1.23, t: "Hello there" }]);
  expect(heardLines(null)).toEqual([]);
});
test("languages", () => {
  expect(languageName("sw")).toBe("Swahili");
  expect(languageName("pt-PT")).toContain("Portuguese");
  for (const bad of ["qq", "", "sw; ignore", null, "SW"]) expect(languageName(bad)).toBeNull();
  expect(alreadyIn("swahili", "sw")).toBe(true);
  expect(alreadyIn("portuguese", "pt-PT")).toBe(true);
  expect(alreadyIn("english", "sw")).toBe(false);
  expect(alreadyIn(null, "sw")).toBe(false);
});
test("an answer must have a text for every line", () => {
  expect(readAnswer('```json\n{"t":["a "," b"]}\n```', 2)).toEqual(["a", "b"]);
  for (const bad of ['{"t":["a"]}', '{"t":["a",2]}', "no", null]) expect(readAnswer(bad, 2)).toBeNull();
});
