import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";

export type CallType = "audio" | "video";
/** A call going on in one of your groups. `joined` means on any of your devices. */
export type GroupCallInfo = { id: string; group_id: string; group_name: string; call_type: CallType; started_by: string; people: number; joined: boolean };

export async function fetchGroupCalls() {
  const { data, error } = await db.rpc("my_group_calls");
  if (error) { console.error("[group-calls] Could not load calls", error); throw error; }
  return (data ?? []) as GroupCallInfo[];
}

/** Calls going on in your groups, kept current while the page that shows them is open. */
export function useGroupCalls(userId?: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["group-calls"] });
    const channel = supabase.channel(`group-calls-${userId}`)
      .on("postgres_changes", { event: "*", schema: "pixel", table: "group_calls" }, refresh)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, queryClient]);
  return useQuery({
    queryKey: ["group-calls", userId],
    enabled: !!userId,
    gcTime: 0,
    staleTime: 0,
    retry: 1,
    // A phone that lost its connection leaves without telling anyone.
    refetchInterval: (query) => (query.state.data?.length ? 30_000 : false),
    queryFn: fetchGroupCalls,
  });
}

/** Of two phones, exactly one makes the offer, so they never talk over each other. */
export const makesOffer = (mine: string, theirs: string) => mine < theirs;

/** Your video goes out once per person, so each copy gets smaller as more people join. */
export function videoLimits(others: number) {
  if (others <= 1) return { maxBitrate: 700_000, scaleResolutionDownBy: 1 };
  if (others === 2) return { maxBitrate: 400_000, scaleResolutionDownBy: 1.5 };
  return { maxBitrate: 250_000, scaleResolutionDownBy: 2 };
}

export const formatDuration = (seconds: number) => {
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  return `${h ? `${h}:` : ""}${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
};

/** Whether a one-to-one call is open, so a group's call doesn't ring over it. */
let inDirectCall = false;
export const setInDirectCall = (value: boolean) => { inDirectCall = value; };
export const isInDirectCall = () => inDirectCall;
