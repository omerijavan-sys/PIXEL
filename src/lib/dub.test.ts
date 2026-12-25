import { expect, mock, test } from "bun:test";

mock.module("@/integrations/supabase/client", () => ({ supabase: {} }));
const { lineAt, pace } = await import("./dub");
const { bestTag } = await import("./speaker");
const { inOrder, pickIsReady } = await import("./series");

const lines = [{ s: 1, e: 3, t: "Habari za asubuhi" }, { s: 3.2, e: 5, t: "Leo tunapika chapati na mboga za majani mengi sana kwa familia" }, { s: 12, e: 14, t: "Kwaheri" }];
test("the line that is due", () => {
  expect([0, 1, 3.1, 3.3, 5.5, 8, 12, 20].map((time) => lineAt(lines, time))).toEqual([-1, 0, 0, 1, 1, -1, 2, -1]);
  expect(lineAt([], 3)).toBe(-1);
});
test("lines are said faster when there is little time, within limits", () => {
  expect(pace(lines, 0)).toBe(0.95);
  expect(pace([{ s: 0, e: 1, t: "a".repeat(100) }, { s: 1, e: 2, t: "b" }], 0)).toBe(1.6);
  expect(pace([{ s: 0, e: 2, t: "今日は家族のために料理を作ります" }, { s: 2.5, e: 3, t: "b" }], 0)).toBeGreaterThan(1);
  expect(pace(lines, 1, 11.9)).toBe(1.6); // started late
});
test("the voice that fits a language", () => {
  const tags = ["en-US", "sw_KE", "pt-BR", "zh-CN", "nb-NO", "es-ES", "fil-PH", "he-IL"];
  expect(["en", "sw", "pt-PT", "no", "fil", "zh-CN", "zh-HK", "yo"].map((code) => bestTag(code, tags))).toEqual(["en-US", "sw_KE", "pt-BR", "nb-NO", "fil-PH", "zh-CN", null, null]);
  expect(bestTag("he", ["iw-IL"])).toBe("iw-IL");
  expect(bestTag("se", ["sew-X"])).toBeNull();
});
test("posts and reels of a series in one order", () => {
  const video = (id: string, episode: number) => ({ id, episode, video_url: "v", caption: null, created_at: "", profiles: { id: "p", username: "u", avatar_url: null } });
  expect(inOrder([video("a", 1), video("c", 3)], [video("b", 2), { ...video("x", 4), video_url: null }]).map((v) => `${v.kind} ${v.id}`)).toEqual(["post a", "reel b", "post c"]);
  expect([null, { id: "1" }, { title: " " }, { title: "Trip" }].map(pickIsReady)).toEqual([true, true, false, true]);
});
