import { expect, test } from "bun:test";
import { canEdit, documentName, messagePreview, noticeText, readFile, readPoll, writePoll } from "./messages";

test("previews never show a file's link", () => {
  expect(messagePreview("[voice]https://media.example/m/posts/a/messages/b.webm|12")).toBe("Voice message");
  expect(messagePreview("[image]https://media.example/x.jpg")).toBe("Photo");
  expect(messagePreview("[hello] there")).toBe("[hello] there");
});

test("your own text can be edited for 15 minutes", () => {
  const now = Date.parse("2027-01-02T10:00:00Z");
  expect(canEdit({ content: "helo", created_at: "2027-01-02T09:46:00Z" }, now)).toBe(true);
  expect(canEdit({ content: "helo", created_at: "2027-01-02T09:44:00Z" }, now)).toBe(false);
  expect(canEdit({ content: "[image]https://media.example/x.jpg", created_at: "2027-01-02T09:59:00Z" }, now)).toBe(false);
});

test("documents keep their name and stay one part of the message", () => {
  expect(readFile("[file]https://m.dev/a.pdf|2048|Ratiba 2027.pdf")).toEqual({ url: "https://m.dev/a.pdf", size: 2048, name: "Ratiba 2027.pdf" });
  expect(messagePreview("[file]https://m.dev/a.pdf|2048|Ratiba 2027.pdf")).toBe("📎 Ratiba 2027.pdf");
  expect(documentName(" a|b\n\u202Efdp.exe.pdf")).toBe("a b fdp.exe.pdf");
  const long = documentName(`${"x".repeat(300)}.docx`);
  expect(long.length).toBe(120);
  expect(long.endsWith(".docx")).toBe(true);
});

test("a poll needs a question and different options", () => {
  expect(writePoll("Where?", ["Beach", "beach "], false)).toBeNull();
  expect(writePoll(" ", ["a", "b"], false)).toBeNull();
  const poll = writePoll(" Where? ", ["Beach", "", "Hills"], true)!;
  expect(readPoll(poll)).toEqual({ q: "Where?", options: ["Beach", "Hills"], many: true });
  expect(messagePreview(poll)).toBe("📊 Where?");
  expect(canEdit({ content: poll, created_at: new Date().toISOString() })).toBe(false);
  expect(messagePreview("[poll] anyone?")).toBe("[poll] anyone?");
});

test("notices say what changed", () => {
  expect(noticeText("[notice]name|A | B", "ben")).toBe("Group renamed to “A | B” by ben");
  expect(messagePreview("[notice]timer|604800")).toBe("New messages disappear after 7 days");
  expect(messagePreview("[notice]timer|0")).toBe("Disappearing messages turned off");
});
