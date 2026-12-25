import { useQuery } from "@tanstack/react-query";
import { db } from "@/lib/db";

export type ChatSetting = { other_id: string; muted: boolean; archived_at: string | null };

/** What you chose for each private chat. Only you can see it. */
export const useChatSettings = (userId?: string) => useQuery({
  queryKey: ["chat-settings", userId],
  enabled: !!userId,
  queryFn: async () => {
    const { data, error } = await db.from("chat_settings").select("other_id, muted, archived_at").eq("user_id", userId);
    if (error) { console.error("[messages] Could not load chat settings", error); throw error; }
    return (data ?? []) as ChatSetting[];
  },
});

export const saveChatSetting = (userId: string, setting: ChatSetting) => db.from("chat_settings").upsert({ user_id: userId, ...setting }, { onConflict: "user_id,other_id" });
