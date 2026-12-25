import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { getChatState } from "@/lib/chat-state";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { MessageCircle } from "lucide-react";
import { IncomingCallOverlay } from "@/components/IncomingCallOverlay";
import { useNavigate } from "react-router-dom";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { fetchGroupCalls, isInDirectCall, type GroupCallInfo } from "@/lib/group-calls";
import { keepPushOn, listenForTaps } from "@/lib/push";
import { tr } from "@/lib/i18n";

export const RealtimeNotifications = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  // navigate changes with every page; a ref keeps the listeners below from reconnecting, which could miss a call.
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);
  const [incomingCall, setIncomingCall] = useState<{
    sessionId: string;
    callerId: string;
    type: string;
    callerName: string;
    callerAvatar: string | null;
  } | null>(null);
  const groupCall = useGroupCall();
  const groupCallRef = useRef(groupCall);
  groupCallRef.current = groupCall;
  const [groupRing, setGroupRing] = useState<{ notice: string; call: GroupCallInfo } | null>(null);

  // Again when PIXEL comes back to the front: they may have allowed notifications in the phone's settings, or been offline.
  useEffect(() => {
    if (!userId) return;
    const keep = () => {
      if (!document.hidden) void keepPushOn(userId).catch((cause: unknown) => console.error("[push] Could not register this device", cause));
    };
    keep();
    document.addEventListener("visibilitychange", keep);
    return () => document.removeEventListener("visibilitychange", keep);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    listenForTaps();

    const RING_MS = 45000;
    const ring = async (call: { id: string; caller_id: string; call_type: string; status: string }, left = RING_MS) => {
      if (call.status !== "ringing") return;
      const { data: caller } = await supabase.from("profiles").select("username, full_name, avatar_url").eq("id", call.caller_id).single();
      setIncomingCall({
        sessionId: call.id,
        callerId: call.caller_id,
        type: call.call_type,
        callerName: caller?.full_name || caller?.username || tr("Unknown"),
        callerAvatar: caller?.avatar_url || null,
      });
      setTimeout(() => setIncomingCall((current) => (current?.sessionId === call.id ? null : current)), left);
    };

    // A group's call: the notice only comes to those it should ring for.
    const ringForGroup = async (notice: { id: string; type: string; chat_group_id: string | null; read: boolean }, left = RING_MS) => {
      if (notice.type !== "group_call" || notice.read || isInDirectCall() || groupCallRef.current.groupId === notice.chat_group_id) return;
      const call = (await fetchGroupCalls().catch(() => [])).find((one) => one.group_id === notice.chat_group_id && !one.joined);
      if (!call) return;
      setGroupRing({ notice: notice.id, call });
      setTimeout(() => setGroupRing((current) => (current?.notice === notice.id ? null : current)), left);
    };

    // Listen for incoming calls
    const callChannel = supabase
      .channel("incoming-calls")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "pixel",
          table: "call_sessions",
          filter: `receiver_id=eq.${userId}`,
        },
        (payload) => void ring(payload.new as Parameters<typeof ring>[0])
      )
      // The caller hung up, or the call was picked up or declined on another device.
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "pixel", table: "call_sessions", filter: `receiver_id=eq.${userId}` },
        (payload) => {
          const call = payload.new as { id: string; status: string };
          if (call.status !== "ringing") setIncomingCall((current) => (current?.sessionId === call.id ? null : current));
        }
      )
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => void ringForGroup(payload.new as Parameters<typeof ringForGroup>[0]))
      // Answered or declined on another device, or the call is over.
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
        const notice = payload.new as { id: string; read: boolean };
        if (notice.read) setGroupRing((current) => (current?.notice === notice.id ? null : current));
      })
      .on("postgres_changes", { event: "DELETE", schema: "pixel", table: "group_calls" }, (payload) => {
        const { id } = payload.old as { id: string };
        setGroupRing((current) => (current?.call.id === id ? null : current));
      })
      .subscribe((state) => {
        if (state !== "SUBSCRIBED") return;
        const leftOf = (since: string) => Math.min(RING_MS, Math.max(5000, RING_MS - (Date.now() - new Date(since).getTime())));
        void db.from("notifications").select("id, type, chat_group_id, read, created_at").eq("user_id", userId).eq("type", "group_call").eq("read", false)
          .gt("created_at", new Date(Date.now() - RING_MS).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
          .then(({ data }) => { if (data) void ringForGroup(data, leftOf(data.created_at)); });
        // PIXEL may have been opened from the call's notification, while it was already ringing.
        void supabase.from("call_sessions").select("id, caller_id, call_type, status, created_at").eq("receiver_id", userId).eq("status", "ringing")
          .gt("created_at", new Date(Date.now() - RING_MS).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
          .then(({ data }) => { if (data) void ring(data, leftOf(data.created_at)); });
      });

    // Listen for incoming messages
    const msgChannel = supabase
      .channel("incoming-messages")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "pixel",
          table: "messages",
          filter: `receiver_id=eq.${userId}`,
        },
        async (payload) => {
          const msg = payload.new as { sender_id: string };
          // A stranger's messages wait quietly in Messages until they are accepted.
          if ((await getChatState(msg.sender_id))?.request) return;
          const { data: chat } = await db.from("chat_settings").select("muted").eq("user_id", userId).eq("other_id", msg.sender_id).maybeSingle();
          if (chat?.muted) return;
          const { data: sender } = await supabase
            .from("profiles")
            .select("username")
            .eq("id", msg.sender_id)
            .single();

          toast.info(tr("New message from {username}", { username: sender?.username || tr("someone") }), {
            duration: 5000,
            icon: <MessageCircle className="h-5 w-5 text-primary" />,
            action: {
              label: tr("Reply"),
              onClick: () => navigateRef.current(`/messages?with=${msg.sender_id}`),
            },
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(callChannel);
      supabase.removeChannel(msgChannel);
    };
  }, [userId]);

  const answer = async (status: "active" | "rejected") => {
    if (!incomingCall) return;
    const { sessionId, callerId, type } = incomingCall;
    setIncomingCall(null);
    if (status === "active") {
      groupCall.leave();
      navigate(`/messages?with=${callerId}&answer=${type}`);
    }
    const { error } = await supabase.from("call_sessions").update({ status }).eq("id", sessionId).eq("status", "ringing");
    if (error) console.error("[calls] Could not update call", error);
  };

  const answerGroup = (accept: boolean) => {
    if (!groupRing) return;
    const { notice, call } = groupRing;
    setGroupRing(null);
    if (accept) {
      navigate(`/messages?group=${call.group_id}`);
      groupCall.join({ groupId: call.group_id, name: call.group_name, type: call.call_type });
    }
    // Stops it ringing on your other devices too.
    void supabase.from("notifications").update({ read: true }).eq("id", notice).then(({ error }) => { if (error) console.error("[group-calls] Could not stop the ringing", error); });
  };

  return (
    <>
      {groupRing && !incomingCall && (
        <IncomingCallOverlay
          key={groupRing.notice}
          callerName={groupRing.call.group_name}
          callType={groupRing.call.call_type}
          note={groupRing.call.call_type === "video" ? tr("@{started_by} started a video call", { started_by: groupRing.call.started_by }) : tr("@{started_by} started a voice call", { started_by: groupRing.call.started_by })}
          onAccept={() => answerGroup(true)}
          onDecline={() => answerGroup(false)}
        />
      )}
      {incomingCall && (
        <IncomingCallOverlay
          callerName={incomingCall.callerName}
          callerAvatar={incomingCall.callerAvatar}
          callType={incomingCall.type}
          onAccept={() => void answer("active")}
          onDecline={() => void answer("rejected")}
        />
      )}
    </>
  );
};
