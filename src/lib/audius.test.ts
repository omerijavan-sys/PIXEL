import { describe, expect, test } from "bun:test";
import { audiusTrack } from "./audius";

describe("audiusTrack", () => {
  test("keeps open songs, with the artist and a link back to Audius", () => {
    const t = audiusTrack({ id: "NlqYaYw", title: " Do U Remember ", permalink: "/uezuriiwav/do-u-remember", user: { name: "uezurii" }, artwork: { "480x480": "https://x/480.jpg" }, access: { stream: true } });
    expect(t).toMatchObject({ id: "audius-NlqYaYw", title: "Do U Remember", artist: "uezurii", platform: "audius", sourceUrl: "https://audius.co/uezuriiwav/do-u-remember" });
    expect(t?.previewUrl).toBe("https://api.audius.co/v1/tracks/NlqYaYw/stream?app_name=PIXEL");
  });
  test("leaves out songs the artist gated or kept from streaming", () => {
    expect(audiusTrack({ id: "a", title: "x", is_stream_gated: true })).toBeNull();
    expect(audiusTrack({ id: "a", title: "x", access: { stream: false } })).toBeNull();
    expect(audiusTrack({ id: "a", title: "x", is_streamable: false })).toBeNull();
  });
});
