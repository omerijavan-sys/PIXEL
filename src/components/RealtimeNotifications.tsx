import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { MessageCircle } from "lucide-react";
import { IncomingCallOverlay } from "@/components/IncomingCallOverlay";
import { useNavigate } from "react-router-dom";
import { listenForTaps } from "@/lib/push";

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

  useEffect(() => {
    if (!userId) return;
    listenForTaps();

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
        async (payload) => {
          const call = payload.new as any;
          if (call.status === "ringing") {
            // Fetch caller profile
            const { data: caller } = await supabase
              .from("profiles")
              .select("username, full_name, avatar_url")
              .eq("id", call.caller_id)
              .single();

            setIncomingCall({
              sessionId: call.id,
              callerId: call.caller_id,
              type: call.call_type,
              callerName: caller?.full_name || caller?.username || "Unknown",
              callerAvatar: caller?.avatar_url || null,
            });

            // Auto-dismiss after 30s
            setTimeout(() => setIncomingCall((current) => (current?.sessionId === call.id ? null : current)), 30000);
          }
        }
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
      .subscribe();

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
          const msg = payload.new as any;
          const { data: sender } = await supabase
            .from("profiles")
            .select("username")
            .eq("id", msg.sender_id)
            .single();

          toast.info(`New message from ${sender?.username || "someone"}`, {
            duration: 5000,
            icon: <MessageCircle className="h-5 w-5 text-primary" />,
            action: {
              label: "Reply",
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
    if (status === "active") navigate(`/messages?with=${callerId}&answer=${type}`);
    const { error } = await supabase.from("call_sessions").update({ status }).eq("id", sessionId).eq("status", "ringing");
    if (error) console.error("[calls] Could not update call", error);
  };

  return (
    <>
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
