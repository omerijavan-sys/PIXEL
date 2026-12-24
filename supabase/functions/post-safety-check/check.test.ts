import { describe, expect, test } from "bun:test";
import { ownImage, ownImages, readVerdict } from "./check";

const ME = "a0000001-0000-4000-8000-000000000001";
const BASE = "https://media.example.com";
const answer = (content: unknown, finish_reason = "stop") => ({ choices: [{ finish_reason, message: { content } }] });

describe("ownImage", () => {
  test("accepts the author's own upload", () => {
    expect(ownImage(`${BASE}/m/posts/${ME}/x.jpg`, ME, BASE)).toBe(`${BASE}/m/posts/${ME}/x.jpg`);
  });
  test("refuses other hosts, people, buckets and tricks", () => {
    for (const url of [undefined, "nope", `https://evil.test/m/posts/${ME}/x.jpg`, `${BASE}/m/posts/${ME.replace("1", "2")}/x.jpg`,
      `${BASE}/m/avatars/${ME}/x.jpg`, `${BASE}/m/posts/${ME}/../../secret`, `${BASE}/m/posts/${ME}/x.jpg?u=1`, `http://169.254.169.254/m/posts/${ME}/x.jpg`]) {
      expect(ownImage(url, ME, BASE)).toBeNull();
    }
  });
});

describe("ownImages", () => {
  const mine = `${BASE}/m/posts/${ME}/x.jpg`;
  test("one, several or none", () => {
    expect(ownImages(mine, ME, BASE)).toEqual([mine]);
    expect(ownImages([mine, mine], ME, BASE)).toEqual([mine, mine]);
    expect(ownImages(undefined, ME, BASE)).toEqual([]);
  });
  test("one bad link or too many refuses them all", () => {
    expect(ownImages([mine, "https://evil.test/x.jpg"], ME, BASE)).toBeNull();
    expect(ownImages([mine, 5], ME, BASE)).toBeNull();
    expect(ownImages(Array(11).fill(mine), ME, BASE)).toBeNull();
  });
});

describe("readVerdict", () => {
  test("reads plain and fenced JSON", () => {
    expect(readVerdict(answer('{"safe":true,"category":"none","reason":""}'))?.safe).toBe(true);
    expect(readVerdict(answer('```json\n{"safe":false,"category":"spam","reason":"Looks like a scam."}\n```'))).toEqual({ safe: false, category: "spam", reason: "Looks like a scam." });
  });
  test("a filtered answer is unsafe", () => expect(readVerdict(answer(null, "content_filter"))?.safe).toBe(false));
  test("no usable answer is not a pass", () => {
    for (const body of [null, {}, answer(""), answer("sure, safe!"), answer('{"safe":"yes"}')]) expect(readVerdict(body)).toBeNull();
  });
});
