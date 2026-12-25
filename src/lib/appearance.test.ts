import { describe, expect, test } from "bun:test";
import { readAppearance } from "@/lib/appearance";

describe("appearance", () => {
  test("starts with PIXEL's own look, calm when the phone asks for it", () => {
    expect(readAppearance(null)).toEqual({ theme: "pixel", text: "medium", calm: false });
    expect(readAppearance(null, true).calm).toBe(true);
    expect(readAppearance('{"calm":false}', true).calm).toBe(false);
  });
  test("ignores damaged or unknown choices", () => {
    expect(readAppearance("{oops")).toEqual({ theme: "pixel", text: "medium", calm: false });
    expect(readAppearance("null").theme).toBe("pixel");
    expect(readAppearance('{"theme":"neon","text":"huge","calm":"yes"}')).toEqual({ theme: "pixel", text: "medium", calm: false });
    expect(readAppearance('{"theme":"forest","text":"large","calm":true}')).toEqual({ theme: "forest", text: "large", calm: true });
  });
});
