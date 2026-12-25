import { db } from "@/lib/db";

/** `request`: they wrote to you and wait for your answer. `waiting`: you wait for theirs, and can send `left` more.
 *  New messages disappear after `disappear_after` seconds, unless it is 0. */
export type ChatState = { request: boolean; waiting: boolean; left: number; disappear_after?: number };

/** Null if it couldn't be loaded. */
export async function getChatState(otherId: string) {
  const { data, error } = await db.rpc("chat_state", { _other: otherId });
  if (error) console.error("[messages] Could not check for a message request", error);
  return (data as ChatState | null) ?? null;
}
