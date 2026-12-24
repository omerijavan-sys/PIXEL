import { expect, test } from "bun:test";
import { messagePreview } from "./messages";

test("previews never show a file's link", () => {
  expect(messagePreview("[voice]https://media.example/m/posts/a/messages/b.webm|12")).toBe("Voice message");
  expect(messagePreview("[image]https://media.example/x.jpg")).toBe("Photo");
  expect(messagePreview("[hello] there")).toBe("[hello] there");
});
