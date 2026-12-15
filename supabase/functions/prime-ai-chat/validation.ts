export type PrimeAiMessage = {
  role: "user" | "assistant";
  content: string;
};

export type PrimeAiMode = "chat" | "auto_reply";

export function validateMode(value: unknown): PrimeAiMode | null {
  if (value === undefined || value === "chat") return "chat";
  if (value === "auto_reply") return "auto_reply";
  return null;
}

export function validateMessages(value: unknown): PrimeAiMessage[] | null {
  if (!Array.isArray(value)) return null;

  const messages: PrimeAiMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;

    const candidate = item as Record<string, unknown>;
    const role = candidate.role;
    const content = candidate.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;

    messages.push({ role, content });
  }

  return messages;
}