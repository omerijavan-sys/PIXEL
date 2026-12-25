import { describe, expect, mock, test } from "bun:test";

mock.module("@/integrations/supabase/client", () => ({ supabase: {} }));
const { formatDuration, makesOffer, videoLimits } = await import("./group-calls");

describe("group calls", () => {
  test("exactly one of two phones makes the offer", () => {
    for (let i = 0; i < 50; i++) {
      const a = crypto.randomUUID(), b = crypto.randomUUID();
      expect(makesOffer(a, b)).toBe(!makesOffer(b, a));
    }
  });
  test("everyone's video together stays affordable", () => {
    for (const others of [1, 2, 3]) expect(others * videoLimits(others).maxBitrate).toBeLessThanOrEqual(800_000);
  });
  test("durations", () => {
    expect(formatDuration(5)).toBe("00:05");
    expect(formatDuration(754)).toBe("12:34");
    expect(formatDuration(3661)).toBe("1:01:01");
  });
});
