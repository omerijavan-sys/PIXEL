import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";

export type ChatGroup = { id: string; name: string; muted: boolean; unread: number; last_message: string | null; last_from: string | null; last_at: string | null; avatar_url?: string | null; description?: string | null; disappear_after?: number; owner?: boolean };

/** Your group chats, the most recently active first. */
export const useChatGroups = (userId?: string) => useQuery({
  queryKey: ["chat-groups", userId],
  enabled: !!userId,
  gcTime: 0,
  retry: 1,
  queryFn: async () => {
    const { data, error } = await db.rpc("my_chat_groups");
    if (error) { console.error("[groups] Could not load groups", error); throw error; }
    return (data ?? []) as ChatGroup[];
  },
});

/** Keeps the list current as messages come and go. The database only sends you those of your own groups. */
export function useWatchChatGroups(userId?: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["chat-groups"] });
    const channel = supabase.channel(`chat-groups-${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "group_messages" }, refresh)
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "group_messages" }, refresh)
      .on("postgres_changes", { event: "DELETE", schema: "pixel", table: "group_messages" }, refresh)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, queryClient]);
}
