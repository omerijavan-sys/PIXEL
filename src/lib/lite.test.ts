import { describe, expect, test } from "bun:test";
import { IS_LITE, LITE_DEFAULTS, allowed } from "./lite";

describe("PIXEL Lite data saver", () => {
  test("full PIXEL builds are not Lite", () => {
    expect(IS_LITE).toBe(false);
  });
  test("defaults keep videos waiting for a tap and photos loading", () => {
    expect(LITE_DEFAULTS).toEqual({ videos: "never", photos: "always" });
  });
  test("choices decide what loads without a tap", () => {
    expect(allowed("always")).toBe(true);
    expect(allowed("never")).toBe(false);
    // With no network information, Lite assumes mobile data.
    expect(allowed("wifi")).toBe(false);
  });
});
