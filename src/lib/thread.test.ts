import { describe, expect, test } from "bun:test";
import { addEarlier, isArchived, likePattern, onlyWords } from "@/lib/thread";

describe("chat threads", () => {
  test("earlier messages go first and never twice", () => {
    expect(addEarlier([{ id: "b" }, { id: "c" }], [{ id: "a" }, { id: "b" }])).toEqual([{ id: "a" }, { id: "b" }, { id: "c" }]);
  });
  test("search takes what was typed literally", () => {
    expect(likePattern(" 50%_off\\ ")).toBe("%50\\%\\_off\\\\%");
  });
  test("links to photos and voice notes aren't words", () => {
    expect(onlyWords([{ content: "https yes" }, { content: "[voice]https://x|3" }, { content: "[image]https://x" }], "https")).toEqual([{ content: "https yes" }]);
  });
  test("polls and names of documents can be found, but not their links", () => {
    const poll = { content: '[poll]{"q":"Beach day?","options":["Yes","No"],"many":false}' }, file = { content: "[file]https://x/beach.pdf|10|Plan.pdf" };
    expect(onlyWords([poll, file], "beach")).toEqual([poll]);
    expect(onlyWords([poll, file], " plan ")).toEqual([file]);
  });
  test("a new message brings an archived chat back unless it is muted", () => {
    const at = "2026-01-02T00:00:00Z", setting = { other_id: "x", muted: false, archived_at: at };
    expect(isArchived(undefined, at)).toBe(false);
    expect(isArchived({ ...setting, archived_at: null }, at)).toBe(false);
    expect(isArchived(setting, "2026-01-01T00:00:00Z")).toBe(true);
    expect(isArchived(setting, "2026-01-03T00:00:00Z")).toBe(false);
    expect(isArchived({ ...setting, muted: true }, "2026-01-03T00:00:00Z")).toBe(true);
  });
});
