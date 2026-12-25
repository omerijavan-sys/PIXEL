import { describe, expect, test } from "bun:test";
import { MAX_DRAFTS, parseDrafts, withDraft, type Draft } from "@/lib/drafts";

const draft = (id: string, caption = id) => ({ id, caption }) as Draft;

describe("drafts", () => {
  test("ignores anything damaged", () => {
    expect(parseDrafts(null)).toEqual([]);
    expect(parseDrafts("{oops")).toEqual([]);
    expect(parseDrafts('{"id":"a"}')).toEqual([]);
    expect(parseDrafts('[null,{"id":"a"},{"id":"b","caption":"hi"}]')).toEqual([draft("b", "hi")]);
  });
  test("replaces the older version and keeps the newest", () => {
    expect(withDraft([draft("a"), draft("b")], draft("b", "new"))).toEqual([draft("b", "new"), draft("a")]);
    const full = Array.from({ length: MAX_DRAFTS }, (_, i) => draft(`${i}`));
    const next = withDraft(full, draft("x"));
    expect(next).toHaveLength(MAX_DRAFTS);
    expect(next[0].id).toBe("x");
  });
});
