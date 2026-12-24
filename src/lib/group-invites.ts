import { useQuery } from "@tanstack/react-query";
import { db } from "@/lib/db";

export type GroupInvite = { group_id: string; name: string; from_id: string; from_username: string; from_avatar: string | null; members: number };
export type GroupPerson = { id: string; username: string; avatar_url: string | null; owner: boolean; invited: boolean };

/** Group chats you were asked to join. */
export const useGroupInvites = (userId?: string) => useQuery({
  queryKey: ["group-invites", userId],
  enabled: !!userId,
  gcTime: 0,
  queryFn: async () => {
    const { data, error } = await db.rpc("my_group_invites");
    if (error) { console.error("[groups] Could not load invites", error); throw error; }
    return (data ?? []) as GroupInvite[];
  },
});
