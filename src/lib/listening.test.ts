import { describe, expect, test } from "bun:test";
import { dayPart, topArtists, type Listen } from "./listening";
import { smartShuffle, shuffled } from "./shuffle";

const l = (id: string, artist: string, at = Date.now()): Listen => ({ id, title: id, artist, albumArt: "", platform: "deezer", previewUrl: "", at });

describe("listening", () => {
  test("topArtists counts the main artist of each credit", () => {
    const top = topArtists([l("a", "Burna Boy"), l("b", "Burna Boy ft. Ed Sheeran"), l("c", "Tems"), l("d", "Old", Date.now() - 40 * 864e5)]);
    expect(top.map((t) => [t.artist, t.count])).toEqual([["Burna Boy", 2], ["Tems", 1]]);
  });
  test("dayPart follows the clock", () => {
    const at = (h: number) => dayPart(new Date(2026, 0, 1, h));
    expect([at(6), at(13), at(19), at(23), at(3)]).toEqual(["morning", "afternoon", "evening", "night", "night"]);
  });
});

describe("shuffles", () => {
  const t = (id: string) => ({ id, title: id, artist: "", albumArt: "", platform: "deezer" as const, previewUrl: "" });
  test("a seeded shuffle is the same each time and keeps every song", () => {
    const list = ["a", "b", "c", "d", "e"].map(t);
    expect(shuffled(list, 7).map((x) => x.id)).toEqual(shuffled(list, 7).map((x) => x.id));
    expect(shuffled(list, 7).map((x) => x.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
  test("smart shuffle keeps the current song first and adds a marked suggestion after every three", () => {
    const list = ["a", "b", "c", "d", "e", "f", "g"].map(t);
    const out = smartShuffle(list, [t("x"), t("a"), t("y")], list[0], 3);
    expect(out[0].id).toBe("a");
    expect(out.filter((s) => s.suggested).map((s) => s.id)).toEqual(["x", "y"]);
    expect(out[4].suggested).toBe(true);
  });
});
