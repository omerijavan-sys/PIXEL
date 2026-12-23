import { expect, test } from "bun:test";
import { mediaLocation } from "./media-location";

const base = "https://media.example.dev";

test("finds files on the media Worker and in Supabase Storage", () => {
  expect(mediaLocation(`${base}/m/posts/u1/messages/a%20b.jpg`, base)).toEqual({ store: "worker", bucket: "posts", path: "u1/messages/a b.jpg" });
  expect(mediaLocation("https://x.supabase.co/storage/v1/object/public/reels/u1/v.mp4?t=1", base)).toEqual({ store: "supabase", bucket: "reels", path: "u1/v.mp4" });
});

test("ignores links to anything else", () => {
  expect(mediaLocation("https://elsewhere.com/m/posts/u1/a.jpg", base)).toBeNull();
  expect(mediaLocation(`${base}/m/secrets/u1/a.jpg`, base)).toBeNull();
  expect(mediaLocation("not a url", base)).toBeNull();
});
