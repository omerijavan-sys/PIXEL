import { IS_LITE, shrinkPhoto } from "@/lib/lite";
import { mediaStorage } from "@/lib/media-storage";
import { deleteMyContent } from "@/lib/delete-content";
import { getChatState, type ChatState } from "@/lib/chat-state";
import { messagePreview } from "@/lib/messages";
import { RequestBar, WaitingNote, type RequestAnswer } from "@/components/MessageRequest";
import { db, errMessage } from "@/lib/db";
import { ReplyBar, ReplyQuote } from "@/components/ReplyQuote";
import { useState, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Phone, Video, Send, X, Mic, MicOff, VideoOff as VideoOffIcon, ArrowLeft, Palette, Users, Paperclip, Play, Pause, Loader2, Bot, Search, UserPlus, CheckCheck, Smile, MessageCircle, Home, Compass, Bell, Plus, Radio, Grid2X2, Settings, CircleHelp, MoreHorizontal } from "lucide-react";
import { generateAiReply } from "@/lib/primeAiClient";
import { toast as sonnerToast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useWebRTC } from "@/hooks/useWebRTC";
import { ReportButton } from "@/components/ReportDialog";
import { GroupChat } from "@/components/GroupChat";
import { useGroupInvites } from "@/lib/group-invites";
import { useChatGroups, useWatchChatGroups } from "@/lib/chat-groups";
import { IncomingCallOverlay } from "@/components/IncomingCallOverlay";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";
import { Logo } from "@/components/Logo";
import { MESSAGE_REACTIONS } from "@/lib/reactions";
import { BottomNav } from "@/components/BottomNav";
import { GifPicker } from "@/components/GifPicker";

// Same calls as the old toast hook, shown through Sonner like the rest of the app.
const toast = ({ title, description, variant }: { title: string; description?: string; variant?: "destructive" }) => {
  if (variant === "destructive") sonnerToast.error(title, { description });
  else sonnerToast(title, { description });
};


interface Message {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
  reply_to?: string | null;
}

interface MessageReaction {
  message_id: string;
  user_id: string;
  emoji: string;
}

interface Profile {
  id: string;
  username: string;
  avatar_url: string | null;
  full_name: string | null;
}

const CHAT_BACKGROUNDS = [
  { name: "Default", value: "" },
  { name: "Night", value: "linear-gradient(135deg, hsl(230 30% 12%), hsl(260 20% 18%))" },
  { name: "Ocean", value: "linear-gradient(135deg, hsl(200 60% 20%), hsl(180 40% 15%))" },
  { name: "Forest", value: "linear-gradient(135deg, hsl(140 30% 15%), hsl(160 25% 10%))" },
  { name: "Sunset", value: "linear-gradient(135deg, hsl(20 50% 20%), hsl(340 40% 18%))" },
  { name: "Purple", value: "linear-gradient(135deg, hsl(270 40% 18%), hsl(300 30% 15%))" },
];

const formatDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
};

const CallOverlay = ({
  user, remoteUserId, callType, selectedProfile, isCaller, onEnd, onConnected,
}: {
  user: { id: string }; remoteUserId: string; callType: "audio" | "video";
  selectedProfile: Profile | undefined; isCaller: boolean; onEnd: () => void; onConnected: () => void;
}) => {
  const { localVideoRef, remoteVideoRef, isConnected, isMuted, isVideoOff, callDuration, startCall, answerCall, hangup, toggleMute, toggleVideo } = useWebRTC({
    userId: user.id, remoteUserId, callType, onCallEnded: onEnd,
  });

  useEffect(() => {
    let closed = false;
    (isCaller ? startCall() : answerCall()).catch((error: unknown) => {
      if (closed) return;
      console.error("[calls] Could not start", error);
      const refused = error instanceof DOMException && error.name === "NotAllowedError";
      toast({ title: refused ? "Allow the microphone to make calls" : "The call couldn't start", description: refused ? (callType === "video" ? "PIXEL also needs the camera for video calls." : "You can change this in your browser or phone settings.") : "Check your microphone and camera, then try again.", variant: "destructive" });
      hangup();
    });
    return () => { closed = true; };
  }, []);
  useEffect(() => { if (isConnected) onConnected(); }, [isConnected, onConnected]);
  // Answered, but the two phones never reached each other. The caller has a timer of its own.
  const hangupRef = useRef(hangup);
  useEffect(() => { hangupRef.current = hangup; }, [hangup]);
  useEffect(() => {
    if (isCaller || isConnected) return;
    const timer = setTimeout(() => { toast({ title: "Couldn't connect the call" }); hangupRef.current(); }, 30000);
    return () => clearTimeout(timer);
  }, [isCaller, isConnected]);

  return (
    <div className="fixed inset-0 bg-black z-50 flex flex-col">
      {callType === "video"
        ? <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 w-full h-full object-cover" />
        : <video ref={remoteVideoRef} autoPlay playsInline className="hidden" />}
      {callType === "video" && <video ref={localVideoRef} autoPlay playsInline muted className="absolute top-4 right-4 w-28 h-40 rounded-xl object-cover border-2 border-border z-10" />}
      {(callType === "audio" || !isConnected) && (
        <div className="flex-1 flex items-center justify-center z-10">
          <div className="text-center text-white">
            <Avatar className="w-32 h-32 mx-auto mb-4">
              <AvatarImage src={selectedProfile?.avatar_url || undefined} />
              <AvatarFallback className="text-4xl">{selectedProfile?.username?.[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <p className="text-2xl font-semibold">{selectedProfile?.full_name || selectedProfile?.username}</p>
            <p className="text-muted-foreground capitalize">{callType} Call</p>
            {isConnected ? (
              <p className="text-sm text-green-400 mt-2">{formatDuration(callDuration)}</p>
            ) : (
              <p className="text-sm text-muted-foreground mt-2 animate-pulse">{isCaller ? "Calling..." : "Connecting..."}</p>
            )}
          </div>
        </div>
      )}
      {callType === "video" && isConnected && (
        <div className="absolute top-4 left-4 z-10 bg-black/50 rounded-full px-3 py-1">
          <p className="text-white text-sm font-mono">{formatDuration(callDuration)}</p>
        </div>
      )}
      <div className="p-8 flex justify-center gap-4 z-10">
        <Button variant="secondary" size="icon" className="h-14 w-14 rounded-full" onClick={toggleMute}>
          {isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </Button>
        {callType === "video" && (
          <Button variant="secondary" size="icon" className="h-14 w-14 rounded-full" onClick={toggleVideo}>
            {isVideoOff ? <VideoOffIcon className="h-6 w-6" /> : <Video className="h-6 w-6" />}
          </Button>
        )}
        <Button variant="destructive" size="icon" className="h-14 w-14 rounded-full" onClick={hangup}>
          <X className="h-6 w-6" />
        </Button>
      </div>
      {callType === "audio" && (
        <>
          <audio ref={localVideoRef as any} autoPlay muted className="hidden" />
          <audio ref={remoteVideoRef as any} autoPlay className="hidden" />
        </>
      )}
    </div>
  );
};

const MessageContent = ({ content, own }: { content: string; own: boolean }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const mediaUrl = content.startsWith("[image]") || content.startsWith("[video]")
    ? content.slice(7)
    : content.startsWith("[voice]")
      ? content.slice(7).split("|")[0]
      : null;
  const { url: securedMediaUrl } = useStorageObjectUrl(mediaUrl, "posts");

  if (content.startsWith("[gif]")) {
    return <img src={content.slice(5)} alt="GIF" className="rounded-xl max-w-full max-h-72 object-cover" loading="lazy" />;
  }
  if (content.startsWith("[image]")) {
    return <img src={securedMediaUrl ?? undefined} alt="" className="rounded-xl max-w-full max-h-80 object-cover" loading="lazy" />;
  }
  if (content.startsWith("[video]")) {
    return (
      <video src={securedMediaUrl ?? undefined} controls playsInline preload={IS_LITE ? "none" : "metadata"} className="rounded-xl max-w-full max-h-80" />
    );
  }
  if (content.startsWith("[voice]")) {
    const rest = content.slice(7);
    const [, durStr] = rest.split("|");
    const duration = parseInt(durStr || "0", 10);
    const toggle = () => {
      const a = audioRef.current;
      if (!a) return;
      if (a.paused) { a.play(); setPlaying(true); } else { a.pause(); setPlaying(false); }
    };
    return (
      <div className="flex items-center gap-2 min-w-[160px]">
        <button
          onClick={toggle}
          className={`h-9 w-9 rounded-full flex items-center justify-center ${own ? "bg-primary-foreground/20" : "bg-foreground/10"}`}
          aria-label={playing ? "Pause voice note" : "Play voice note"}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <div className="flex-1">
          <div className="h-1 rounded-full bg-current opacity-30" />
          <p className="text-[11px] opacity-70 mt-1">Voice • {duration}s</p>
        </div>
        <audio ref={audioRef} src={securedMediaUrl ?? undefined} onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} preload="metadata" />
      </div>
    );
  }
  return <p className="text-sm whitespace-pre-wrap break-words">{content}</p>;
};

const Messages = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const selectedChatRef = useRef(selectedChat);
  selectedChatRef.current = selectedChat;
  const [messageText, setMessageText] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeCall, setActiveCall] = useState<{ type: "audio" | "video"; isCaller: boolean; sessionId?: string } | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const typingChannel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingSent = useRef(0);

  // Open a chat straight from a link such as /messages?with=<user id>
  useEffect(() => {
    const target = searchParams.get("with");
    if (target) { setSelectedChat(target); setShowGroups(false); }
    else if (searchParams.get("groups") || searchParams.get("group")) setShowGroups(true);
    // Picked up from the incoming-call screen, which can appear on any page.
    const answer = searchParams.get("answer");
    if (target && (answer === "audio" || answer === "video")) {
      setActiveCall({ type: answer, isCaller: false });
      setSearchParams({ with: target }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Typing indicator over a broadcast channel shared by the two people in this chat.
  useEffect(() => {
    setPeerTyping(false);
    if (!user || !selectedChat) return;
    const room = `typing-${[user.id, selectedChat].sort().join("-")}`;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase.channel(room, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.from !== selectedChat) return;
        setPeerTyping(true);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => setPeerTyping(false), 3000);
      })
      .subscribe();
    typingChannel.current = channel;
    return () => { clearTimeout(hideTimer); typingChannel.current = null; void supabase.removeChannel(channel); };
  }, [user, selectedChat]);

  const announceTyping = () => {
    if (!user || Date.now() - lastTypingSent.current < 1500) return;
    lastTypingSent.current = Date.now();
    void typingChannel.current?.send({ type: "broadcast", event: "typing", payload: { from: user.id } });
  };
  const [messages, setMessages] = useState<Message[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [listVersion, setListVersion] = useState(0);
  const sending = useRef(false);
  useEffect(() => setReplyTo(null), [selectedChat]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const recordingInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [chatBg, setChatBg] = useState("");
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [showGroups, setShowGroups] = useState(false);
  const { data: groupInvites = [], refetch: refetchGroupInvites } = useGroupInvites(user?.id);
  const { data: chatGroups = [], refetch: refetchChatGroups } = useChatGroups(user?.id);
  useWatchChatGroups(user?.id);
  // Muted groups keep their own count in the list but don't call for attention here.
  const groupUnread = chatGroups.reduce((sum, group) => sum + (group.muted ? 0 : group.unread), 0);
  const groupNewsCount = groupInvites.length + groupUnread;
  const groupNews = [groupInvites.length && `${groupInvites.length} group ${groupInvites.length === 1 ? "invite" : "invites"}`, groupUnread && `${groupUnread} unread in groups`].filter(Boolean);
  const groupBadge = groupNewsCount > 0 && <span aria-label={groupNews.join(", ")} className="ml-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-fuchsia-500 px-1 text-[10px] font-bold text-white">{groupNewsCount > 99 ? "99+" : groupNewsCount}</span>;
  const [gifOpen, setGifOpen] = useState(false);
  const [lastMessages, setLastMessages] = useState<Record<string, Message>>({});
  const lastMessagesRef = useRef(lastMessages);
  useEffect(() => { lastMessagesRef.current = lastMessages; }, [lastMessages]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [searchText, setSearchText] = useState("");
  const [aiChats, setAiChats] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("ai_chats") || "[]")); } catch { return new Set(); }
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [messageReactions, setMessageReactions] = useState<Record<string, MessageReaction[]>>({});
  const [reactingTo, setReactingTo] = useState<string | null>(null);

  const persistAiChats = (s: Set<string>) => {
    setAiChats(new Set(s));
    localStorage.setItem("ai_chats", JSON.stringify([...s]));
  };
  const toggleAiForCurrentChat = () => {
    if (!selectedChat) return;
    const next = new Set(aiChats);
    if (next.has(selectedChat)) next.delete(selectedChat); else next.add(selectedChat);
    persistAiChats(next);
    toast({ title: next.has(selectedChat) ? "AI mode ON" : "AI mode OFF", description: next.has(selectedChat) ? "Prime AI will reply on your behalf in this chat." : "Auto-replies disabled." });
  };

  const { data: profiles } = useQuery({
    queryKey: ["profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, username, avatar_url, full_name").neq("id", user?.id || "");
      return (data || []) as Profile[];
    },
    enabled: !!user,
  });

  // Strangers' messages wait here until you accept them. Declined ones stay out of the lists.
  const [showRequests, setShowRequests] = useState(false);
  const { data: requests = [], refetch: refetchRequests } = useQuery({
    queryKey: ["message-requests", user?.id],
    enabled: !!user,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("my_message_requests");
      if (error) { console.error("[messages] Could not load message requests", error); throw error; }
      return (data ?? []) as { from_id: string; declined: boolean }[];
    },
  });
  const pendingIds = requests.filter((request) => !request.declined).map((request) => request.from_id);
  const closedIds = new Set(requests.map((request) => request.from_id));
  useEffect(() => { if (!pendingIds.length) setShowRequests(false); }, [pendingIds.length]);

  const [chatInfo, setChatInfo] = useState<(ChatState & { with: string }) | null>(null);
  const chatInfoRef = useRef(chatInfo);
  const loadChatInfo = useCallback(async (other: string) => {
    const state = await getChatState(other);
    if (selectedChatRef.current === other) {
      const info = { with: other, ...(state ?? { request: false, waiting: false, left: 0 }) };
      chatInfoRef.current = info;
      setChatInfo(info);
    }
    return state;
  }, []);
  const chatState = chatInfo?.with === selectedChat ? chatInfo : null;

  const markRead = useCallback(async (other: string) => {
    if (!user) return;
    const { error } = await supabase.from("messages").update({ read_at: new Date().toISOString() })
      .eq("sender_id", other).eq("receiver_id", user.id).is("read_at", null);
    if (error) console.error("[messages] Could not mark messages read", error);
    setUnreadCounts((current) => ({ ...current, [other]: 0 }));
  }, [user]);

  const answerRequest = async (choice: RequestAnswer) => {
    if (!selectedChat || !user) return;
    const other = selectedChat;
    const { error } = choice === "block"
      ? await supabase.from("blocked_users").insert({ blocker_id: user.id, blocked_id: other })
      : await db.rpc("answer_message_request", { _from: other, _accept: choice === "accept" });
    if (error) {
      console.error("[messages] Could not answer the request", error);
      toast({ title: "That didn't work", description: "Try again.", variant: "destructive" });
      return;
    }
    await refetchRequests();
    if (choice === "accept") {
      await loadChatInfo(other);
      await markRead(other);
    } else {
      setSelectedChat(null);
      toast({ title: choice === "block" ? "Blocked" : "Request declined" });
    }
  };

  // Fetch last messages for contact list
  useEffect(() => {
    if (!user || !profiles?.length) return;
    const fetchLastMessages = async () => {
      // One query for the newest messages instead of one request per contact.
      const map: Record<string, Message> = {};
      const { data: recent, error: recentError } = await supabase
        .from("messages")
        .select("*")
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .order("created_at", { ascending: false })
        .limit(500);
      if (recentError) throw recentError;
      for (const m of (recent ?? []) as Message[]) {
        const other = m.sender_id === user.id ? m.receiver_id : m.sender_id;
        if (!map[other]) map[other] = m;
      }
      setLastMessages(map);
      const { data: unread, error: unreadError } = await supabase
        .from("messages")
        .select("sender_id")
        .eq("receiver_id", user.id)
        .is("read_at", null);
      if (unreadError) {
        console.error("[messages] Could not load unread message counts", unreadError);
        return;
      }
      const counts: Record<string, number> = {};
      for (const message of unread ?? []) counts[message.sender_id] = (counts[message.sender_id] ?? 0) + 1;
      setUnreadCounts(counts);
    };
    void fetchLastMessages().catch((error: unknown) => console.error("[messages] Could not load conversations", error));
  }, [user, profiles, listVersion]);

  const { data: showActivity } = useQuery({
    queryKey: ["show-activity", user?.id],
    enabled: !!user,
    gcTime: 0, // always re-read, it may have just been changed in Settings
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("show_activity").eq("id", user!.id).single();
      if (error) throw error;
      return data.show_activity;
    },
  });

  // Only people with Activity status on join this channel, so turning it off hides you (and others from you).
  useEffect(() => {
    if (!user || !showActivity) return;
    const channel = supabase.channel("pixel-message-presence", { config: { presence: { key: user.id } } });
    const syncOnlineUsers = () => {
      const ids = new Set(Object.keys(channel.presenceState()));
      ids.delete(user.id);
      setOnlineIds(ids);
    };
    channel
      .on("presence", { event: "sync" }, syncOnlineUsers)
      .on("presence", { event: "join" }, syncOnlineUsers)
      .on("presence", { event: "leave" }, syncOnlineUsers)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void channel.track({ user_id: user.id, online_at: new Date().toISOString() });
        }
      });
    return () => { setOnlineIds(new Set()); void supabase.removeChannel(channel); };
  }, [user, showActivity]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  // While our call rings, watch for the other person declining it.
  const currentCallId = useRef<string | null>(null);
  const callConnected = useRef(false);
  const [placedCallId, setPlacedCallId] = useState<string | null>(null);
  const ringingCallId = activeCall && placedCallId === activeCall.sessionId ? placedCallId : null;
  useEffect(() => {
    if (!ringingCallId) return;
    let handled = false;
    const giveUp = (title: string) => {
      if (handled || callConnected.current) return;
      handled = true;
      void markCallEnded(ringingCallId);
      setActiveCall((call) => (call?.sessionId === ringingCallId ? null : call));
      toast({ title });
    };
    let timer = setTimeout(() => giveUp("No answer"), 45000);
    let answered = false;
    const onStatus = (status?: string) => {
      if (status === "active" && !answered) {
        answered = true;
        clearTimeout(timer);
        timer = setTimeout(() => giveUp("Couldn't connect the call"), 30000);
      }
      if (status !== "rejected" || handled) return;
      handled = true;
      setActiveCall((call) => (call?.sessionId === ringingCallId ? null : call));
      toast({ title: "Call declined" });
    };
    const channel = supabase
      .channel(`call-status-${ringingCallId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "call_sessions", filter: `id=eq.${ringingCallId}` },
        (payload) => onStatus((payload.new as { status?: string }).status))
      .subscribe((state) => {
        // They may have declined before this subscription was ready.
        if (state === "SUBSCRIBED") void supabase.from("call_sessions").select("status").eq("id", ringingCallId).maybeSingle().then(({ data }) => onStatus(data?.status));
      });
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [ringingCallId]);

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel("msg-notifications")
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "messages", filter: `receiver_id=eq.${user.id}` }, async (payload) => {
        const msg = payload.new as Message;
        setLastMessages((prev) => ({ ...prev, [msg.sender_id]: msg }));
        if ((await getChatState(msg.sender_id))?.request) return void refetchRequests();
        if (msg.sender_id !== selectedChat) {
          setUnreadCounts((prev) => ({ ...prev, [msg.sender_id]: (prev[msg.sender_id] ?? 0) + 1 }));
          const sender = profiles?.find(p => p.id === msg.sender_id);
          toast({ title: `New message from ${sender?.username || "someone"}`, description: messagePreview(msg.content).substring(0, 80) });
        }
        // AI auto-reply on the user's behalf when enabled for this chat
        if (aiChats.has(msg.sender_id) && !msg.content.startsWith("[")) {
          try {
            const { data: history } = await supabase
              .from("messages")
              .select("sender_id, content, created_at")
              .or(`and(sender_id.eq.${user.id},receiver_id.eq.${msg.sender_id}),and(sender_id.eq.${msg.sender_id},receiver_id.eq.${user.id})`)
              .order("created_at", { ascending: true })
              .limit(20);
            const convo = (history || []).map((m: any) => ({
              role: (m.sender_id === user.id ? "assistant" : "user") as "assistant" | "user",
              content: String(m.content || ""),
            })).filter((m) => !m.content.startsWith("["));
            const reply = await generateAiReply(convo, "auto_reply");
            if (reply) {
              const { data: sentReply } = await supabase.from("messages").insert({ sender_id: user.id, receiver_id: msg.sender_id, content: reply }).select().single();
              if (sentReply && msg.sender_id === selectedChat) {
                setMessages((prev) => [...prev, sentReply]);
              }
            }
          } catch (e) {
            console.error("AI auto-reply failed", e);
          }
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, selectedChat, profiles, aiChats, refetchRequests]);

  useEffect(() => {
    if (!user || !selectedChat) return;
    const fetchMessages = async () => {
      const stateLoaded = loadChatInfo(selectedChat);
      const { data } = await supabase
        .from("messages").select("*")
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${selectedChat}),and(sender_id.eq.${selectedChat},receiver_id.eq.${user.id})`)
        .order("created_at", { ascending: true });
      setMessages(data || []);
      const ids = (data ?? []).map((message) => message.id);
      if (ids.length > 0) {
        const { data: reactionRows, error: reactionError } = await supabase
          .from("message_reactions")
          .select("message_id, user_id, emoji")
          .in("message_id", ids);
        if (reactionError) console.error("[messages] Could not load reactions", reactionError);
        const grouped: Record<string, MessageReaction[]> = {};
        for (const row of reactionRows ?? []) (grouped[row.message_id] ??= []).push(row);
        setMessageReactions(grouped);
      } else {
        setMessageReactions({});
      }
      if (!(await stateLoaded)?.request) await markRead(selectedChat);
    };
    fetchMessages();
    const channel = supabase
      .channel("messages")
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "messages", filter: `sender_id=eq.${selectedChat}` }, (payload) => {
        const incoming = payload.new as Message;
        setMessages((prev) => prev.some((message) => message.id === incoming.id) ? prev : [...prev, incoming]);
        setLastMessages((prev) => ({ ...prev, [selectedChat]: incoming }));
        if (incoming.receiver_id !== user.id) return;
        if (chatInfoRef.current?.waiting) void loadChatInfo(selectedChat); // they answered, so the chat is open now
        if (!chatInfoRef.current?.request) {
          void supabase.from("messages").update({ read_at: new Date().toISOString() }).eq("id", incoming.id);
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, selectedChat, loadChatInfo, markRead]);

  useEffect(() => {
    if (!user) return;
    const applyChange = (payload: { eventType: string; new: Partial<MessageReaction>; old: Partial<MessageReaction> }) => {
      setMessageReactions((prev) => {
        const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as MessageReaction;
        if (!row?.message_id || !row.user_id) return prev;
        const others = (prev[row.message_id] ?? []).filter((reaction) => reaction.user_id !== row.user_id);
        return { ...prev, [row.message_id]: payload.eventType === "DELETE" ? others : [...others, row] };
      });
    };
    const channel = supabase
      .channel("message-reactions-" + user.id)
      .on("postgres_changes", { event: "*", schema: "pixel", table: "message_reactions" }, applyChange)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user]);

  const reactToMessage = async (messageId: string, emoji: string) => {
    setReactingTo(null);
    if (!user) return;
    const previous = messageReactions[messageId] ?? [];
    const mine = previous.find((reaction) => reaction.user_id === user.id);
    const others = previous.filter((reaction) => reaction.user_id !== user.id);
    const removing = mine?.emoji === emoji;
    setMessageReactions((prev) => ({ ...prev, [messageId]: removing ? others : [...others, { message_id: messageId, user_id: user.id, emoji }] }));
    const { error } = removing
      ? await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", user.id)
      : await supabase.from("message_reactions").upsert({ message_id: messageId, user_id: user.id, emoji }, { onConflict: "message_id,user_id" });
    if (error) {
      console.error("[messages] Could not update reaction", error);
      setMessageReactions((prev) => ({ ...prev, [messageId]: previous }));
      toast({ title: "Couldn't react to that message", variant: "destructive" });
    }
  };

  const insertMessage = async (content: string) => {
    if (!selectedChat || !user) return false;
    const { data: sent, error } = await supabase.from("messages").insert({ sender_id: user.id, receiver_id: selectedChat, content, reply_to: replyTo?.id ?? null }).select().single();
    if (error) { console.error("[messages] Could not send", error); toast({ title: "Couldn't send your message", description: error.code === "P0001" ? errMessage(error) : "Try again.", variant: "destructive" }); void loadChatInfo(selectedChat); return false; }
    setReplyTo(null);
    setMessages((prev) => [...prev, sent]);
    setLastMessages((prev) => ({ ...prev, [selectedChat]: sent }));
    // Someone who hasn't accepted you yet hears about it once, from the database.
    if (chatState?.waiting) { await loadChatInfo(selectedChat); return true; }
    await supabase.from("notifications").insert({ user_id: selectedChat, from_user_id: user.id, type: "message", title: "New message", body: messagePreview(content).substring(0, 100) });
    return true;
  };

  const sendMessage = async () => {
    const text = messageText;
    if (!text.trim() || sending.current) return;
    sending.current = true;
    if (await insertMessage(text)) setMessageText((current) => (current === text ? "" : current));
    sending.current = false;
  };

  /** Takes a message off the screen and refreshes the chat list. Also used when the other person unsends one. */
  const dropMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((message) => message.id !== id));
    setReplyTo((current) => (current?.id === id ? null : current));
    if (Object.values(lastMessagesRef.current).some((message) => message.id === id)) setListVersion((version) => version + 1);
  }, []);

  const unsend = async (id: string) => {
    if (!window.confirm("Unsend this message? It disappears for both of you, but they may have already read it.")) return;
    try {
      await deleteMyContent("message", id);
      dropMessage(id);
    } catch (error) {
      console.error("[messages] Could not unsend", error);
      toast({ title: "Couldn't unsend that message", description: "Try again.", variant: "destructive" });
    }
  };

  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel(`unsent-${user.id}`)
      .on("postgres_changes", { event: "DELETE", schema: "pixel", table: "messages" }, ({ old }) => dropMessage((old as { id: string }).id))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user, dropMessage]);

  const uploadToStorage = async (original: Blob, originalExt: string) => {
    if (!user) return null;
    // Lite sends photos at phone size, which saves data for both people.
    const blob = IS_LITE ? await shrinkPhoto(original) : original;
    const ext = blob === original ? originalExt : "jpg";
    const path = `${user.id}/messages/${crypto.randomUUID()}.${ext}`;
    const { error } = await mediaStorage.from("posts").upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) { toast({ title: "Upload failed", description: error.message, variant: "destructive" }); return null; }
    const { data } = mediaStorage.from("posts").getPublicUrl(path);
    return data.publicUrl;
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user || !selectedChat) return;
    if (file.size > 25 * 1024 * 1024) { toast({ title: "File too large", description: "Max 25MB", variant: "destructive" }); return; }
    setUploading(true);
    const ext = file.name.split(".").pop() || (file.type.startsWith("video") ? "mp4" : "jpg");
    const url = await uploadToStorage(file, ext);
    setUploading(false);
    if (!url) return;
    const prefix = file.type.startsWith("video") ? "[video]" : "[image]";
    await insertMessage(`${prefix}${url}`);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast({ title: "Mic unavailable", variant: "destructive" }); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(t));
      const mr = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      recordedChunksRef.current = [];
      recordStartRef.current = Date.now();
      mr.ondataavailable = (ev) => { if (ev.data.size > 0) recordedChunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const mime = (mr.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        setUploading(true);
        const url = await uploadToStorage(blob, mime.includes("mp4") ? "m4a" : "webm");
        setUploading(false);
        if (url) await insertMessage(`[voice]${url}|${duration}`);
      };
      mr.start();
      setIsRecording(true); setRecordingTime(0);
      recordingInterval.current = setInterval(() => setRecordingTime((t) => t + 1), 1000);
    } catch {
      toast({ title: "Microphone permission denied", variant: "destructive" });
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (recordingInterval.current) clearInterval(recordingInterval.current);
    mediaRecorderRef.current?.stop();
    mediaRecorderRef.current = null;
    setRecordingTime(0);
  };

  const cancelRecording = () => {
    setIsRecording(false);
    if (recordingInterval.current) clearInterval(recordingInterval.current);
    const mr = mediaRecorderRef.current;
    if (mr) {
      mr.onstop = () => mr.stream.getTracks().forEach((t) => t.stop());
      mr.stop();
    }
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    setRecordingTime(0);
  };

  const startCall = async (type: "audio" | "video") => {
    if (!selectedChat || !user) return;
    const sessionId = crypto.randomUUID();
    currentCallId.current = sessionId;
    callConnected.current = false;
    setActiveCall({ type, isCaller: true, sessionId });
    const { error } = await supabase.from("call_sessions").insert({ id: sessionId, caller_id: user.id, receiver_id: selectedChat, call_type: type, status: "ringing" });
    if (error) {
      console.error("[messages] Could not start call", error);
      setActiveCall(null);
      if (error.code === "42501") toast({ title: `You can't call ${selectedProfile?.username ?? "this person"}`, description: "They choose who can call them. You can still send a message." });
      else toast({ title: "Call failed", description: "Could not start the call. Try again.", variant: "destructive" });
      return;
    }
    // Hung up before the call was even saved: tell the other phone to stop ringing.
    if (currentCallId.current !== sessionId) return markCallEnded(sessionId);
    setPlacedCallId(sessionId);
  };

  /** Also stops the other person's phone ringing if they hadn't picked up yet. */
  const markCallEnded = async (sessionId: string) => {
    const { error } = await supabase.from("call_sessions").update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", sessionId).in("status", ["ringing", "active"]);
    if (error) console.error("[messages] Could not end call", error);
  };

  const endCall = () => {
    currentCallId.current = null;
    if (activeCall?.sessionId) void markCallEnded(activeCall.sessionId);
    setActiveCall(null);
  };

  const selectedProfile = profiles?.find((p) => p.id === selectedChat);

  if (showGroups) {
    return (
      <div className="relative z-10 flex h-[100dvh] flex-col bg-[#050505] text-white">
        <GroupChat onBack={() => { setShowGroups(false); setSearchParams({}, { replace: true }); void refetchGroupInvites(); void refetchChatGroups(); }} />
      </div>
    );
  }

  const shownLast = (id: string) => (closedIds.has(id) && !showRequests ? undefined : lastMessages[id]);
  // Sort profiles: those with messages first, by most recent
  const sortedProfiles = [...(profiles || [])].sort((a, b) => {
    const aMsg = shownLast(a.id);
    const bMsg = shownLast(b.id);
    if (aMsg && bMsg) return new Date(bMsg.created_at).getTime() - new Date(aMsg.created_at).getTime();
    if (aMsg) return -1;
    if (bMsg) return 1;
    return 0;
  });

  const filteredProfiles = sortedProfiles.filter((profile) => {
    if (showRequests && !pendingIds.includes(profile.id)) return false;
    const query = searchText.trim().toLowerCase();
    return !query || `${profile.full_name || ""} ${profile.username}`.toLowerCase().includes(query);
  });
  const navigationItems = [
    { to: "/home", label: "Home", icon: Home },
    { to: "/explore", label: "Explore", icon: Compass },
    { to: "/messages", label: "Messages", icon: MessageCircle },
    { to: "/notifications", label: "Notifications", icon: Bell },
    { to: "/create", label: "Create", icon: Plus },
    { to: "/live", label: "Live", icon: Radio },
    { to: "/saved", label: "Grid", icon: Grid2X2 },
    { to: user ? `/profile/${user.id}` : "/auth", label: "Profile", icon: UserPlus },
  ];

  const requestsRow = showRequests ? (
    <button type="button" onClick={() => setShowRequests(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-white/[0.06]"><ArrowLeft className="h-4 w-4" />Message requests</button>
  ) : pendingIds.length > 0 && (
    <button type="button" onClick={() => setShowRequests(true)} className="flex w-full items-center gap-3 rounded-xl border border-fuchsia-300/20 bg-fuchsia-500/10 px-3 py-3 text-left hover:bg-fuchsia-500/15">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08]"><MessageCircle className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Message requests</span><span className="block truncate text-xs text-zinc-400">From people you don't follow</span></span>
      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold text-white">{pendingIds.length}</span>
    </button>
  );

  const conversationList = (
    <aside className={`min-h-0 flex-col border-white/10 bg-[#08080b]/65 lg:flex lg:border-r ${selectedChat ? "hidden" : "flex"} lg:w-[360px] lg:shrink-0`}>
      <div className="border-b border-white/10 bg-white/[0.03] p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => setShowGroups(true)} className="h-9 gap-1.5 border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10">
              <Users className="h-4 w-4" /><span>Groups</span>{groupBadge}
            </Button>
            <Button variant="ghost" size="icon" onClick={() => navigate("/people")} aria-label="Start a new conversation" className="text-zinc-300 hover:bg-fuchsia-400/10 hover:text-white">
              <UserPlus className="h-5 w-5" />
            </Button>
          </div>
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search messages..." className="h-10 rounded-xl border-white/10 bg-black/30 pl-9 text-sm placeholder:text-zinc-500 focus-visible:ring-fuchsia-400/50" />
        </label>
      </div>
      <div className="scrollbar-hide min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {requestsRow}
        {filteredProfiles.map((profile) => {
          const last = shownLast(profile.id);
          const unread = last ? unreadCounts[profile.id] ?? 0 : 0;
          const online = onlineIds.has(profile.id);
          const preview = last
            ? messagePreview(last.content)
            : `@${profile.username}`;
          return (
            <button
              key={profile.id}
              onClick={() => setSelectedChat(profile.id)}
              className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${
                selectedChat === profile.id
                  ? "border-fuchsia-300/40 bg-gradient-to-r from-fuchsia-500/15 via-rose-500/[0.08] to-white/[0.04] shadow-[0_0_22px_rgba(217,70,239,0.12)]"
                  : "border-white/[0.08] bg-white/[0.025] hover:border-white/15 hover:bg-white/[0.06]"
              }`}
            >
              <span className="relative shrink-0">
                <Avatar className="h-11 w-11 ring-1 ring-white/10">
                  <AvatarImage src={profile.avatar_url || undefined} alt="" />
                  <AvatarFallback className="bg-white/[0.08] text-sm text-zinc-200">{profile.username[0]?.toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111015] ${online ? "bg-emerald-400" : "bg-amber-400"}`} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-zinc-100">{profile.full_name || profile.username}</span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-zinc-400">@{profile.username} · {preview}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                {last && <span className="text-[10px] text-zinc-500">{new Date(last.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
                {unread > 0
                  ? <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>
                  : last?.sender_id === user?.id && <CheckCheck className="h-3.5 w-3.5 text-zinc-500" />}
              </span>
            </button>
          );
        })}
        {filteredProfiles.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">{searchText ? "No conversations match your search." : "No conversations yet. Find people to start chatting."}</p>
        )}
      </div>
    </aside>
  );

  const chatThread = (
    <section className={`min-h-0 min-w-0 flex-1 flex-col bg-[#09080c]/70 ${selectedChat ? "flex" : "hidden lg:flex"}`}>
      {selectedChat && selectedProfile ? (
        <>
          <header className="z-10 flex shrink-0 items-center justify-between border-b border-white/10 bg-[#111015]/80 px-3 py-3 backdrop-blur-xl sm:px-5">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Button variant="ghost" size="icon" aria-label="Back to conversations" className="h-9 w-9 shrink-0 text-zinc-300 hover:bg-white/10 lg:hidden" onClick={() => setSelectedChat(null)}>
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <Link to={`/profile/${selectedChat}`} className="relative shrink-0">
                <Avatar className="h-10 w-10 ring-2 ring-fuchsia-400/40 ring-offset-2 ring-offset-[#111015]">
                  <AvatarImage src={selectedProfile.avatar_url || undefined} alt="" />
                  <AvatarFallback>{selectedProfile.username[0]?.toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111015] ${onlineIds.has(selectedChat) ? "bg-emerald-400" : "bg-amber-400"}`} />
              </Link>
              <Link to={`/profile/${selectedChat}`} className="min-w-0">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-white sm:text-base">{selectedProfile.full_name || selectedProfile.username}</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <span className={`h-1.5 w-1.5 rounded-full ${onlineIds.has(selectedChat) ? "bg-emerald-400" : "bg-amber-400"}`} />
                  {onlineIds.has(selectedChat) ? "Active now" : `@${selectedProfile.username}`}
                </span>
              </Link>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <Button variant={aiChats.has(selectedChat) ? "default" : "ghost"} size="icon" className={`h-9 w-9 ${aiChats.has(selectedChat) ? "bg-gradient-to-r from-primary to-accent text-white" : "text-zinc-300 hover:bg-white/10 hover:text-white"}`} onClick={toggleAiForCurrentChat} title="AI Mode — let Prime AI reply on your behalf" aria-label="Toggle AI replies">
                <Bot className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" onClick={() => setShowBgPicker(!showBgPicker)} aria-label="Chat background"><Palette className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" onClick={() => startCall("audio")} aria-label="Start voice call"><Phone className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" onClick={() => startCall("video")} aria-label="Start video call"><Video className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="hidden h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white sm:inline-flex" aria-label="More conversation options"><MoreHorizontal className="h-4 w-4" /></Button>
            </div>
          </header>

          {aiChats.has(selectedChat) && (
            <div className="shrink-0 border-b border-white/10 bg-gradient-to-r from-fuchsia-500/10 to-rose-500/10 px-3 py-2 text-center text-[11px] text-zinc-300">
              <Bot className="mr-1 inline h-3.5 w-3.5" /> AI replies are enabled for this conversation.
            </div>
          )}

          {showBgPicker && (
            <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-white/10 bg-white/[0.03] p-3">
              {CHAT_BACKGROUNDS.map((bg) => (
                <button key={bg.name} onClick={() => { setChatBg(bg.value); setShowBgPicker(false); }} className={`h-10 w-10 shrink-0 rounded-lg border-2 ${chatBg === bg.value ? "border-fuchsia-300" : "border-white/10"}`} style={{ background: bg.value || "#09080c" }} title={bg.name} aria-label={`${bg.name} chat background`} />
              ))}
            </div>
          )}

          <div data-thread className="scrollbar-hide flex-1 space-y-4 overflow-y-auto px-3 py-5 sm:px-6" style={{ background: chatBg || "radial-gradient(ellipse at 68% 42%, rgba(120,25,90,0.16), transparent 54%), radial-gradient(ellipse at 5% 90%, rgba(60,35,110,0.14), transparent 44%), #09080c" }}>
            {messages.map((message) => {
              const own = message.sender_id === user?.id;
              const answered = message.reply_to ? messages.find((other) => other.id === message.reply_to) : undefined;
              return (
                <div key={message.id} data-message={message.id} className={`flex items-end gap-2 ${own ? "justify-end" : "justify-start"}`}>
                  {!own && (
                    <Avatar className="mb-5 h-7 w-7 shrink-0">
                      <AvatarImage src={selectedProfile.avatar_url || undefined} alt="" />
                      <AvatarFallback className="text-[10px]">{selectedProfile.username[0]?.toUpperCase()}</AvatarFallback>
                    </Avatar>
                  )}
                  <div className={`group relative max-w-[82%] sm:max-w-[72%] ${own ? "items-end" : "items-start"} flex flex-col`}>
                    {!chatState?.request && <div className={`absolute top-1 z-10 ${own ? "right-full mr-1" : "left-full ml-1"}`}>
                      <button
                        type="button"
                        onClick={() => setReactingTo((current) => (current === message.id ? null : message.id))}
                        aria-label="React to message"
                        aria-expanded={reactingTo === message.id}
                        className={`rounded-full p-1.5 text-zinc-400 transition-opacity hover:bg-white/10 hover:text-amber-200 focus:opacity-100 ${reactingTo === message.id ? "opacity-100" : "opacity-60 sm:opacity-0 sm:group-hover:opacity-100"}`}
                      >
                        <Smile className="h-4 w-4" />
                      </button>
                      {reactingTo === message.id && (
                        <div role="menu" aria-label="Choose a reaction" className={`absolute bottom-full mb-1 flex gap-0.5 rounded-full border border-white/10 bg-[#15131a]/95 px-1.5 py-1 shadow-xl backdrop-blur-xl ${own ? "right-0" : "left-0"}`}>
                          {MESSAGE_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              role="menuitem"
                              onClick={() => void reactToMessage(message.id, emoji)}
                              aria-label={`React with ${emoji}`}
                              className={`rounded-full p-1 text-xl leading-none transition-transform hover:scale-125 ${messageReactions[message.id]?.some((reaction) => reaction.user_id === user?.id && reaction.emoji === emoji) ? "bg-white/15" : ""}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>}
                    <div className={`rounded-2xl border px-3.5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.18)] sm:px-4 ${
                      own
                        ? "rounded-br-md border-fuchsia-300/20 bg-gradient-to-br from-fuchsia-500/25 via-rose-500/15 to-white/[0.06] text-white"
                        : "rounded-bl-md border-white/10 bg-white/[0.07] text-zinc-100 backdrop-blur-xl"
                    } ${message.content.startsWith("[image]") || message.content.startsWith("[video]") || message.content.startsWith("[gif]") ? "p-1.5" : ""}`}>
                      {message.reply_to && <ReplyQuote id={message.reply_to} name={answered && (answered.sender_id === user?.id ? "You" : selectedProfile.username)} content={answered?.content} />}
                      <MessageContent content={message.content} own={own} />
                    </div>
                    {(messageReactions[message.id]?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setReactingTo(message.id)}
                        aria-label={`Reactions: ${messageReactions[message.id].map((reaction) => reaction.emoji).join(" ")}`}
                        className={`-mt-2 flex items-center gap-0.5 rounded-full border border-white/10 bg-[#1b1920] px-1.5 py-0.5 text-xs shadow ${own ? "mr-2 self-end" : "ml-2 self-start"}`}
                      >
                        {[...new Set(messageReactions[message.id].map((reaction) => reaction.emoji))].join("")}
                        {messageReactions[message.id].length > 1 && <span className="pl-0.5 text-[10px] text-zinc-400">{messageReactions[message.id].length}</span>}
                      </button>
                    )}
                    <span className="mt-1 flex items-center gap-1 px-1 text-[11px] text-zinc-400">
                      {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {own && <CheckCheck className={`h-3.5 w-3.5 ${message.read_at ? "text-fuchsia-300" : "text-zinc-500"}`} aria-label={message.read_at ? "Read" : "Sent"} />}
                      {!chatState?.request && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => setReplyTo(message)}>Reply</button>}
                      {own && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => void unsend(message.id)}>Unsend</button>}
                      <ReportButton type="message" id={message.id} ownerId={message.sender_id} className="ml-1 hover:text-zinc-300">Report</ReportButton>
                    </span>
                  </div>
                </div>
              );
            })}
            {messages.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">Say hello to start the conversation.</p>}
            <div ref={messagesEndRef} />
          </div>

          <input ref={fileInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleFileSelect} />
          <GifPicker open={gifOpen} onOpenChange={setGifOpen} onPick={(url) => void insertMessage(`[gif]${url}`)} />
          <footer className="shrink-0 border-t border-white/10 bg-[#111015]/85 px-3 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-xl sm:px-5">
            {!chatState ? <div className="h-[54px]" /> : chatState.request ? <RequestBar key={selectedChat} name={selectedProfile.username} onAnswer={answerRequest} /> : isRecording ? (
              <div className="flex items-center gap-2">
                <Button onClick={cancelRecording} size="icon" variant="ghost" className="rounded-full text-zinc-300"><X className="h-5 w-5" /></Button>
                <div className="flex flex-1 items-center gap-2 rounded-full bg-rose-500/10 px-4 py-2 text-sm"><span className="h-3 w-3 animate-pulse rounded-full bg-rose-500" />Recording... {recordingTime}s</div>
                <Button onClick={stopRecording} size="icon" variant="destructive" className="rounded-full"><Send className="h-5 w-5" /></Button>
              </div>
            ) : (
              <>
              {chatState.waiting && <WaitingNote name={selectedProfile.username} left={chatState.left} />}
              {replyTo && <ReplyBar name={replyTo.sender_id === user?.id ? "yourself" : selectedProfile.username} content={replyTo.content} onCancel={() => setReplyTo(null)} />}
              {peerTyping && <p className="px-3 pb-1 text-xs italic text-fuchsia-200" aria-live="polite">typing…</p>}
              <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] p-1.5 shadow-[0_0_24px_rgba(217,70,239,0.08)] focus-within:border-fuchsia-300/40">
                {!chatState.waiting && <><Button variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} disabled={uploading} aria-label="Attach photo or video" className="h-9 w-9 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setGifOpen(true)} aria-label="GIF" className="h-8 w-8 shrink-0 rounded-lg text-[10px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-white">GIF</Button></>}
                <Input value={messageText} onChange={(event) => { setMessageText(event.target.value); announceTyping(); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} disabled={chatState.waiting && chatState.left === 0} placeholder="Type a message..." aria-label="Type a message" className="h-10 min-w-0 flex-1 border-0 bg-transparent px-2 text-sm text-white shadow-none placeholder:text-zinc-500 focus-visible:ring-0" />
                <Button variant="ghost" size="icon" onClick={() => setMessageText((text) => `${text}${text ? " " : ""}😊`)} aria-label="Add emoji" className="h-8 w-8 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-amber-200"><Smile className="h-4 w-4" /></Button>
                <Button onClick={() => void sendMessage()} disabled={!messageText.trim() || uploading} aria-label="Send message" className="h-9 shrink-0 rounded-full bg-gradient-to-r from-fuchsia-500 via-rose-500 to-amber-400 px-4 text-white shadow-[0_0_16px_rgba(217,70,239,0.22)] hover:opacity-90">
                  <span className="hidden sm:inline">Send</span><Send className="h-4 w-4 sm:ml-2" />
                </Button>
                {!chatState.waiting && <Button variant="ghost" size="icon" onClick={startRecording} disabled={uploading} aria-label="Record voice message" className="h-9 w-9 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><Mic className="h-4 w-4" /></Button>}
              </div>
              </>
            )}
          </footer>
        </>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-4 text-center text-zinc-400 lg:flex">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-fuchsia-300/20 bg-white/[0.04] shadow-[0_0_40px_rgba(217,70,239,0.12)]"><MessageCircle className="h-9 w-9 text-fuchsia-200" /></div>
          <div><h2 className="text-lg font-semibold text-zinc-100">Your messages</h2><p className="mt-1 text-sm">Choose a conversation or start a new one.</p></div>
          <Button onClick={() => navigate("/people")} className="bg-gradient-to-r from-fuchsia-500 to-rose-500 text-white"><UserPlus className="mr-2 h-4 w-4" />New message</Button>
        </div>
      )}
    </section>
  );

  const shellNavigation = (
    <aside className="hidden h-full w-[220px] shrink-0 flex-col border-r border-white/10 bg-[#07070a]/80 px-3 py-6 lg:flex">
      <Link to="/home" aria-label="PIXEL Home" className="mb-8 px-3"><Logo /></Link>
      <nav className="flex flex-col gap-1" aria-label="Main navigation">
        {navigationItems.map(({ to, label, icon: Icon }) => (
          <Link key={label} to={to} aria-current={label === "Messages" ? "page" : undefined} className={`flex h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors ${label === "Messages" ? "border border-rose-300/20 bg-gradient-to-r from-fuchsia-500/25 to-rose-500/15 text-white shadow-[0_0_20px_rgba(217,70,239,0.12)]" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"}`}>
            <Icon className="h-5 w-5" />{label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto space-y-1">
        <Link to="/settings" className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><Settings className="h-5 w-5" />Settings</Link>
        <Link to="/about" className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><CircleHelp className="h-5 w-5" />Help</Link>
      </div>
    </aside>
  );

  return (
    <div className="relative z-10 flex h-[100dvh] w-full overflow-hidden bg-[#050505] text-white">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-0 bg-[radial-gradient(ellipse_at_68%_45%,rgba(126,24,94,0.2),transparent_42%),radial-gradient(ellipse_at_12%_82%,rgba(55,37,120,0.18),transparent_38%),radial-gradient(ellipse_at_88%_100%,rgba(156,91,23,0.1),transparent_30%)]" />
      {shellNavigation}
      <main className="relative z-10 flex min-h-0 min-w-0 flex-1">
        <div className={`flex min-h-0 w-full flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:hidden ${selectedChat ? "hidden" : "flex"}`}>
          <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0b0a0e]/85 px-4 py-3 backdrop-blur-xl">
            <div className="flex items-center gap-3"><Button variant="ghost" size="icon" aria-label="Back home" onClick={() => navigate("/home")} className="text-zinc-300"><ArrowLeft className="h-5 w-5" /></Button><h1 className="text-xl font-semibold">Messages</h1></div>
            <div className="flex items-center gap-1"><Button variant="outline" size="sm" onClick={() => setShowGroups(true)} className="border-white/10 bg-white/[0.04] text-zinc-200"><Users className="mr-1.5 h-4 w-4" />Groups{groupBadge}</Button><Button variant="ghost" size="icon" aria-label="New message" onClick={() => navigate("/people")} className="text-zinc-300"><UserPlus className="h-5 w-5" /></Button></div>
          </header>
          <div className="border-b border-white/10 px-4 py-3"><label className="relative block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" /><Input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search messages..." className="h-10 rounded-xl border-white/10 bg-white/[0.04] pl-9 text-white placeholder:text-zinc-500" /></label></div>
          <div className="scrollbar-hide min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {requestsRow}
        {filteredProfiles.map((profile) => {
              const last = shownLast(profile.id);
              const unread = last ? unreadCounts[profile.id] ?? 0 : 0;
              const preview = last ? messagePreview(last.content) : `@${profile.username}`;
              return <button key={profile.id} onClick={() => setSelectedChat(profile.id)} className="flex w-full items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-left hover:bg-white/[0.07]">
                <span className="relative shrink-0"><Avatar className="h-12 w-12"><AvatarImage src={profile.avatar_url || undefined} alt="" /><AvatarFallback>{profile.username[0]?.toUpperCase()}</AvatarFallback></Avatar><span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111015] ${onlineIds.has(profile.id) ? "bg-emerald-400" : "bg-amber-400"}`} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{profile.full_name || profile.username}</span><span className="mt-1 block truncate text-xs text-zinc-400">{preview}</span></span>
                <span className="flex shrink-0 flex-col items-end gap-1">{last && <span className="text-[10px] text-zinc-500">{new Date(last.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}{unread > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold">{unread}</span>}</span>
              </button>;
            })}
            {filteredProfiles.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">{searchText ? "No conversations match your search." : "No conversations yet. Find people to start chatting."}</p>}
          </div>
        </div>
        <div className={`hidden min-h-0 min-w-0 flex-1 lg:flex ${selectedChat ? "lg:flex" : ""}`}>
          {conversationList}
          {chatThread}
        </div>
        {selectedChat && <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:hidden">{chatThread}</div>}
      </main>

      {!selectedChat && <BottomNav />}

      {activeCall && user && selectedChat && (
        <CallOverlay user={user} remoteUserId={selectedChat} callType={activeCall.type} selectedProfile={selectedProfile} isCaller={activeCall.isCaller} onEnd={endCall} onConnected={() => { callConnected.current = true; }} />
      )}
    </div>
  );
};

export default Messages;
