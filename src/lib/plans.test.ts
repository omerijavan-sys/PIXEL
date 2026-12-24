import { expect, test } from "bun:test";
import { daysLeft, EFFECTS, planLevel, planName, PLANS } from "./plans";

test("plans go up in level and every effect belongs to one", () => {
  expect(PLANS.map((p) => p.level)).toEqual([1, 2, 3]);
  expect(EFFECTS.map((e) => e.level)).toEqual([1, 2, 3]);
  expect(planLevel("nova")).toBe(2);
  expect(planLevel("ultra")).toBe(0);
  expect(planName(null)).toBe("");
});

test("days left counts a part of a day as one", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  expect(daysLeft("2026-12-24T13:00:00Z", now)).toBe(1);
  expect(daysLeft("2026-12-27T12:00:00Z", now)).toBe(3);
  expect(daysLeft("2026-12-23T12:00:00Z", now)).toBe(0);
});
