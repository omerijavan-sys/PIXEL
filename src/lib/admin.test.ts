import { expect, test } from "bun:test";
import { atLeast, compareWeeks, describeAction, describeNote } from "./admin";

test("each role includes the ones below it", () => {
  expect(atLeast("owner", "admin")).toBe(true);
  expect(atLeast("admin", "admin")).toBe(true);
  expect(atLeast("moderator", "admin")).toBe(false);
  expect(atLeast("admin", "owner")).toBe(false);
});

test("the log reads as plain words", () => {
  expect(describeAction({ action: "remove", content_type: "reel_comment", note: null })).toBe("removed a comment by");
  expect(describeAction({ action: "new_thing", content_type: null, note: null })).toBe("new thing");
  expect(describeNote("scam, 7 days")).toBe("Scam or fraud, 7 days");
  expect(describeNote("until lifted")).toBe("until lifted");
});

test("weeks are compared in words", () => {
  expect(compareWeeks(5, 2)).toBe("up from 2 the week before");
  expect(compareWeeks(1, 4)).toBe("down from 4 the week before");
  expect(compareWeeks(3, 3)).toBe("same as the week before");
});
