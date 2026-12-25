import { describe, expect, test } from "bun:test";
import { gifBox, gifRatio, gifWithSize } from "./gif";

describe("GIF sizes", () => {
  test("the picker keeps the shape in the link", () => {
    expect(gifWithSize("https://media.giphy.com/a/giphy.gif", 480, 270)).toBe("https://media.giphy.com/a/giphy.gif#w=480&h=270");
    expect(gifWithSize("https://media.giphy.com/a/giphy.gif")).toBe("https://media.giphy.com/a/giphy.gif");
    expect(gifRatio("https://media.giphy.com/a/giphy.gif#w=480&h=270")).toBeCloseTo(16 / 9);
  });
  test("old messages without a shape, and odd shapes, stay usable", () => {
    expect(gifRatio("https://media.giphy.com/a/giphy.gif")).toBeNull();
    expect(gifRatio("https://x/y.gif#w=1000&h=1")).toBe(4);
    expect(gifBox(0.5).width).toContain("10.00rem");
  });
});
