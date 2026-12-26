import { describe, expect, test } from "bun:test";
import { directRun, playsDirect } from "./direct-play";
import type { Track } from "@/contexts/MusicPlayerContext";

const t = (id: string, platform: Track["platform"]): Track => ({ id, title: id, artist: "", albumArt: "", platform, previewUrl: `https://x/${id}` });

describe("directRun", () => {
  test("hands the phone the songs around this one that can play with the app closed", () => {
    const queue = [t("y1", "youtube"), t("a1", "audius"), t("p1", "pixel"), t("a2", "audius"), t("d1", "deezer"), t("a3", "audius")];
    const run = directRun(queue, queue[2]);
    expect(run.songs.map((s) => s.id)).toEqual(["a1", "p1", "a2"]);
    expect(run.index).toBe(1);
  });
  test("a song outside the list plays alone", () => {
    const song = t("a9", "audius");
    expect(directRun([t("a1", "audius")], song)).toEqual({ songs: [song], index: 0 });
  });
  test("only Audius and PIXEL songs play directly", () => {
    expect(["youtube", "deezer", "spotify", "audius", "pixel"].map((p) => playsDirect({ platform: p as Track["platform"] }))).toEqual([false, false, false, true, true]);
  });
});
