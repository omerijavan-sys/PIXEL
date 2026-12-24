import { expect, test } from "bun:test";
import { canEdit, messagePreview } from "./messages";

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
