import { expect, test } from "bun:test";
import { enhancePixels } from "./enhance-photo";

const grey = (values: number[]) => new Uint8ClampedArray(values.flatMap((v) => [v, v, v, 255]));

test("a flat, dull photo gets more contrast and stays grey", () => {
  const data = grey(Array.from({ length: 400 }, (_, i) => (i % 20 < 10 ? 100 : 140)));
  enhancePixels(data, 20, 20);
  expect(data[0]).toBeLessThan(100);
  expect(data[4 * 19]).toBeGreaterThan(140);
  for (let i = 0; i < data.length; i += 4) {
    expect(data[i]).toBe(data[i + 1]);
    expect(data[i + 3]).toBe(255);
  }
});

test("one plain colour is left as it is", () => {
  const data = grey(Array(100).fill(80));
  enhancePixels(data, 10, 10);
  expect(new Set(data).size).toBe(2);
  expect(data[0]).toBe(80);
});

test("a night photo keeps its blacks", () => {
  const data = grey(Array.from({ length: 400 }, (_, i) => (i % 20 < 10 ? 0 : 100)));
  enhancePixels(data, 20, 20);
  expect(data[0]).toBe(0);
  expect(data[4 * 19]).toBeGreaterThan(100);
});
