import { deleteMyContent } from "@/lib/delete-content";
import { getChatState, type ChatState } from "@/lib/chat-state";
import { canEdit, messagePreview } from "@/lib/messages";
import { RequestBar, WaitingNote, type RequestAnswer } from "@/components/MessageRequest";
import { db, errMessage } from "@/lib/db";
import { EditBar, ReplyBar, ReplyQuote } from "@/components/ReplyQuote";
import { ChatSearch } from "@/components/ChatSearch";
import { ForwardDialog } from "@/components/ForwardDialog";
import { saveChatSetting, useChatSettings, type ChatSetting } from "@/lib/chat-settings";
import { THREAD_PAGE, isArchived } from "@/lib/thread";
import { useThread } from "@/hooks/useThread";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useState, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Phone, Video, Send, X, Mic, MicOff, VideoOff as VideoOffIcon, PhoneOff, SwitchCamera, MonitorUp, MonitorOff, PictureInPicture2, Maximize2, Minimize2, SignalLow, ArrowLeft, Palette, Users, Paperclip, Loader2, Bot, Search, UserPlus, CheckCheck, Smile, MessageCircle, Home, Compass, Bell, Plus, Radio, Grid2X2, Settings, CircleHelp, MoreHorizontal, Archive, ArchiveRestore, BellOff, Forward } from "lucide-react";
import { generateAiReply } from "@/lib/primeAiClient";
import { toast as sonnerToast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useWebRTC, canShareScreen } from "@/hooks/useWebRTC";
import { ReportButton } from "@/components/ReportDialog";
import { GroupChat } from "@/components/GroupChat";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { setInDirectCall } from "@/lib/group-calls";
import { useGroupInvites } from "@/lib/group-invites";
import { useChatGroups, useWatchChatGroups } from "@/lib/chat-groups";
import { IncomingCallOverlay } from "@/components/IncomingCallOverlay";
import { useChatMedia } from "@/hooks/useChatMedia";
import { MessageContent, keepAtEnd } from "@/components/MessageContent";
import { Logo } from "@/components/Logo";
import { MESSAGE_REACTIONS } from "@/lib/reactions";
import { BottomNav } from "@/components/BottomNav";
import { GifPicker } from "@/components/GifPicker";
import { tr } from "@/lib/i18n";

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
  edited_at?: string | null;
  forwarded?: boolean;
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
  is_deactivated?: boolean;
}

const CHAT_BACKGROUNDS = [
  { name: tr("Default"), value: "" },
  { name: tr("Night"), value: "linear-gradient(135deg, hsl(230 30% 12%), hsl(260 20% 18%))" },
  { name: tr("Ocean"), value: "linear-gradient(135deg, hsl(200 60% 20%), hsl(180 40% 15%))" },
  { name: tr("Forest"), value: "linear-gradient(135deg, hsl(140 30% 15%), hsl(160 25% 10%))" },
  { name: tr("Sunset"), value: "linear-gradient(135deg, hsl(20 50% 20%), hsl(340 40% 18%))" },
  { name: tr("Purple"), value: "linear-gradient(135deg, hsl(270 40% 18%), hsl(300 30% 15%))" },
];

const formatDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
};

const CallButton = ({ label, off, onClick, children }: { label: string; off?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={off} onClick={(event) => { event.stopPropagation(); onClick(); }}
    className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-colors ${off ? "bg-white text-black hover:bg-white/90" : "bg-white/15 text-white backdrop-blur hover:bg-white/25"}`}>{children}</button>
);

const CallOverlay = ({
  user, remoteUserId, callType, selectedProfile, isCaller, onEnd, onConnected,
}: {
  user: { id: string }; remoteUserId: string; callType: "audio" | "video";
  selectedProfile: Profile | undefined; isCaller: boolean; onEnd: () => void; onConnected: () => void;
}) => {
  const {
    localVideoRef, remoteVideoRef, isConnected, isMuted, isVideoOff, callDuration, startCall, answerCall, hangup, toggleMute, toggleVideo,
    isSharing, shareScreen, stopSharing, facing, flipCamera, remote, quality,
  } = useWebRTC({ userId: user.id, remoteUserId, callType, onCallEnded: onEnd });
  const overlayRef = useRef<HTMLDivElement>(null);
  const [cameras, setCameras] = useState(1);
  const [swapped, setSwapped] = useState(false);
  const [controls, setControls] = useState(true);
  const [fullScreen, setFullScreen] = useState(false);
  const video = callType === "video";
  const name = selectedProfile?.full_name || selectedProfile?.username || "";

  useEffect(() => {
    let closed = false;
    (isCaller ? startCall() : answerCall()).catch((error: unknown) => {
      if (closed) return;
      console.error("[calls] Could not start", error);
      const refused = error instanceof DOMException && error.name === "NotAllowedError";
      toast({ title: refused ? tr("Allow the microphone to make calls") : tr("The call couldn't start"), description: refused ? (callType === "video" ? tr("PIXEL also needs the camera for video calls.") : tr("You can change this in your browser or phone settings.")) : tr("Check your microphone and camera, then try again."), variant: "destructive" });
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
    const timer = setTimeout(() => { toast({ title: tr("Couldn't connect the call") }); hangupRef.current(); }, 30000);
    return () => clearTimeout(timer);
  }, [isCaller, isConnected]);

  useEffect(() => {
    if (!video) return;
    void navigator.mediaDevices?.enumerateDevices().then((devices) => setCameras(devices.filter((device) => device.kind === "videoinput").length)).catch(() => undefined);
  }, [video, isConnected]);
  // Keep the screen on during the call, as a sleeping screen can cut it off.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, over = false;
    const keepAwake = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock?.request("screen");
        if (over) void next?.release(); else lock = next ?? null;
      } catch (error) { console.warn("[calls] The screen may turn off", error); }
    };
    void keepAwake();
    document.addEventListener("visibilitychange", keepAwake);
    return () => { over = true; document.removeEventListener("visibilitychange", keepAwake); void lock?.release(); };
  }, []);
  // In a video call the buttons step aside after a few seconds; a tap brings them back.
  useEffect(() => {
    if (!video || !isConnected || !controls) return;
    const timer = setTimeout(() => setControls(false), 5000);
    return () => clearTimeout(timer);
  }, [video, isConnected, controls]);
  useEffect(() => {
    const changed = () => setFullScreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    };
  }, []);

  const share = async () => {
    try {
      if (isSharing) await stopSharing();
      else await shareScreen();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") return; // they chose not to share
      console.error("[calls] Could not share the screen", error);
      toast({ title: tr("Couldn't share your screen"), variant: "destructive" });
    }
  };
  const flip = () => flipCamera().catch((error) => { console.error("[calls] Could not switch camera", error); toast({ title: tr("Couldn't switch camera") }); });
  const toggleFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void overlayRef.current?.requestFullscreen?.().catch(() => undefined);
  };
  const pictureInPicture = () => {
    const element = remoteVideoRef.current;
    if (!element) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    else void element.requestPictureInPicture?.().catch((error) => console.error("[calls] Picture in picture failed", error));
  };
  const canFullScreen = typeof document !== "undefined" && !!document.fullscreenEnabled;
  const canPictureInPicture = video && typeof document !== "undefined" && !!document.pictureInPictureEnabled;

  const remotePictureOff = video && isConnected && remote.videoOff && !remote.sharing;
  const bigIsMine = video && swapped;
  const remoteClass = bigIsMine
    ? "absolute right-4 top-[calc(4.5rem+env(safe-area-inset-top))] z-20 h-40 w-28 cursor-pointer rounded-2xl border-2 border-white/20 bg-black object-cover shadow-xl"
    : `absolute inset-0 h-full w-full bg-black ${remote.sharing ? "object-contain" : "object-cover"}`;
  const localClass = bigIsMine
    ? `absolute inset-0 h-full w-full bg-black ${isSharing ? "object-contain" : "object-cover"} ${!isSharing && facing === "user" ? "-scale-x-100" : ""}`
    : `absolute right-4 top-[calc(4.5rem+env(safe-area-inset-top))] z-20 h-40 w-28 cursor-pointer rounded-2xl border-2 border-white/20 bg-black object-cover shadow-xl ${!isSharing && facing === "user" ? "-scale-x-100" : ""}`;

  return (
    <div ref={overlayRef} role="dialog" aria-modal="true" aria-label={video ? tr("Video call") : tr("Voice call")}
      onClick={() => setControls(true)}
      className="fixed inset-0 z-50 flex flex-col bg-black pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      {video
        ? <video ref={remoteVideoRef} autoPlay playsInline className={remoteClass} onClick={(event) => { if (bigIsMine) { event.stopPropagation(); setSwapped(false); } }} />
        : <video ref={remoteVideoRef} autoPlay playsInline className="hidden" />}
      {video && <video ref={localVideoRef} autoPlay playsInline muted aria-label={tr("Your camera. Tap to swap.")} className={localClass}
        onClick={(event) => { if (!bigIsMine) { event.stopPropagation(); setSwapped(true); } }} />}
      {video && isVideoOff && !isSharing && <div className={`pointer-events-none z-20 flex items-center justify-center bg-zinc-900 ${bigIsMine ? "absolute inset-0" : "absolute right-4 top-[calc(4.5rem+env(safe-area-inset-top))] h-40 w-28 rounded-2xl"}`}><VideoOffIcon className="h-6 w-6 text-white/60" /></div>}

      {(!video || !isConnected || (remotePictureOff && !bigIsMine)) && (
        <div className="z-10 flex flex-1 items-center justify-center">
          <div className="text-center text-white">
            <Avatar className="mx-auto mb-4 h-32 w-32">
              <AvatarImage src={selectedProfile?.avatar_url || undefined} />
              <AvatarFallback className="text-4xl">{selectedProfile?.username?.[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <p className="text-2xl font-semibold">{name}</p>
            <p className="text-white/60">{remotePictureOff ? tr("Camera off") : video ? tr("Video call") : tr("Voice call")}</p>
            {isConnected ? (
              <p className="mt-2 text-sm text-green-400">{formatDuration(callDuration)}</p>
            ) : (
              <p className="mt-2 animate-pulse text-sm text-white/60">{isCaller ? tr("Calling...") : tr("Connecting...")}</p>
            )}
            {isConnected && remote.muted && <p className="mt-2 inline-flex items-center gap-1 text-sm text-rose-300"><MicOff className="h-4 w-4" />{tr("{name} is muted", { name })}</p>}
          </div>
        </div>
      )}

      {isConnected && (
        <div className={`absolute left-4 top-[calc(1rem+env(safe-area-inset-top))] z-30 flex max-w-[calc(100%-9rem)] flex-col gap-1.5 transition-opacity ${video && !controls ? "opacity-0" : "opacity-100"}`}>
          {video && <div className="flex items-center gap-2 rounded-full bg-black/55 px-3 py-1 text-sm text-white backdrop-blur">
            <span className="truncate font-medium">{name}</span>
            <span className="font-mono text-white/80">{formatDuration(callDuration)}</span>
          </div>}
          {video && remote.muted && <span className="inline-flex w-fit items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs text-rose-300"><MicOff className="h-3.5 w-3.5" />{tr("Muted")}</span>}
          {isSharing && <span role="status" className="inline-flex w-fit items-center gap-1 rounded-full bg-fuchsia-600/90 px-2.5 py-1 text-xs font-medium text-white"><MonitorUp className="h-3.5 w-3.5" />{tr("You're sharing your screen")}</span>}
          {remote.sharing && <span className="inline-flex w-fit items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white"><MonitorUp className="h-3.5 w-3.5" />{tr("{name} is sharing their screen", { name })}</span>}
          {(quality === "poor" || quality === "bad") && <span role="status" className={`inline-flex w-fit items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs ${quality === "bad" ? "text-rose-300" : "text-amber-300"}`}><SignalLow className="h-3.5 w-3.5" />{quality === "bad" ? tr("Very weak connection") : tr("Weak connection")}</span>}
        </div>
      )}

      <div className={`z-30 mt-auto flex flex-wrap justify-center gap-3 p-6 transition-opacity sm:gap-4 ${video && !controls ? "pointer-events-none opacity-0" : "opacity-100"}`}>
        <CallButton label={isMuted ? tr("Unmute") : tr("Mute")} off={isMuted} onClick={toggleMute}>{isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}</CallButton>
        {video && <CallButton label={isVideoOff ? tr("Turn camera on") : tr("Turn camera off")} off={isVideoOff} onClick={toggleVideo}>{isVideoOff ? <VideoOffIcon className="h-6 w-6" /> : <Video className="h-6 w-6" />}</CallButton>}
        {video && cameras > 1 && !isSharing && <CallButton label={tr("Switch camera")} onClick={() => void flip()}><SwitchCamera className="h-6 w-6" /></CallButton>}
        {video && canShareScreen() && <CallButton label={isSharing ? tr("Stop sharing") : tr("Share screen")} off={isSharing} onClick={() => void share()}>{isSharing ? <MonitorOff className="h-6 w-6" /> : <MonitorUp className="h-6 w-6" />}</CallButton>}
        {canPictureInPicture && isConnected && <CallButton label={tr("Picture in picture")} onClick={pictureInPicture}><PictureInPicture2 className="h-6 w-6" /></CallButton>}
        {canFullScreen && <CallButton label={fullScreen ? tr("Exit full screen") : tr("Full screen")} onClick={toggleFullScreen}>{fullScreen ? <Minimize2 className="h-6 w-6" /> : <Maximize2 className="h-6 w-6" />}</CallButton>}
        <button type="button" aria-label={tr("End call")} title={tr("End call")} onClick={(event) => { event.stopPropagation(); hangup(); }}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-500"><PhoneOff className="h-6 w-6" /></button>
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

const Messages = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const selectedChatRef = useRef(selectedChat);
  selectedChatRef.current = selectedChat;
  const [messageText, setMessageText] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeCall, setActiveCall] = useState<{ type: "audio" | "video"; isCaller: boolean; sessionId?: string } | null>(null);
  const groupCall = useGroupCall();
  const inDirectCall = !!activeCall;
  useEffect(() => { setInDirectCall(inDirectCall); return () => setInDirectCall(false); }, [inDirectCall]);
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
  const [editing, setEditing] = useState<Message | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** Forgets the edit in progress, of any message or of one that has gone. */
  const stopEditing = useCallback((id?: string) => {
    if (!editingRef.current || (id && editingRef.current.id !== id)) return;
    setEditing(null);
    setMessageText("");
  }, []);
  useEffect(() => { setReplyTo(null); stopEditing(); }, [selectedChat, stopEditing]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chatBg, setChatBg] = useState("");
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [showGroups, setShowGroups] = useState(false);
  const { data: groupInvites = [], refetch: refetchGroupInvites } = useGroupInvites(user?.id);
  const { data: chatGroups = [], refetch: refetchChatGroups } = useChatGroups(user?.id);
  useWatchChatGroups(user?.id);
  // Muted groups keep their own count in the list but don't call for attention here.
  const groupUnread = chatGroups.reduce((sum, group) => sum + (group.muted ? 0 : group.unread), 0);
  const groupNewsCount = groupInvites.length + groupUnread;
  const groupNews = [groupInvites.length && (groupInvites.length === 1 ? tr("{count} group invite", { count: groupInvites.length }) : tr("{count} group invites", { count: groupInvites.length })), groupUnread && tr("{groupUnread} unread in groups", { groupUnread })].filter(Boolean);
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
  /** Shows a message's new words, or that it was read. */
  const applyUpdate = useCallback((next: Partial<Message> & { id: string }) => {
    setMessages((prev) => prev.map((message) => (message.id === next.id ? { ...message, ...next } : message)));
    setLastMessages((prev) => {
      const found = Object.entries(prev).find(([, message]) => message.id === next.id);
      return found ? { ...prev, [found[0]]: { ...found[1], ...next } } : prev;
    });
  }, []);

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
    toast({ title: next.has(selectedChat) ? tr("AI mode ON") : tr("AI mode OFF"), description: next.has(selectedChat) ? tr("Prime AI will reply on your behalf in this chat.") : tr("Auto-replies disabled.") });
  };

  const { data: profiles } = useQuery({
    queryKey: ["profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, username, avatar_url, full_name, is_deactivated").neq("id", user?.id || "");
      return (data || []) as Profile[];
    },
    enabled: !!user,
  });

  // Strangers' messages wait here until you accept them. Declined ones stay out of the lists.
  const [showRequests, setShowRequests] = useState(false);
  const { data: chatSettings = [], refetch: refetchChatSettings } = useChatSettings(user?.id);
  const settingOf = (id: string) => chatSettings.find((setting) => setting.other_id === id);
  const chatSettingsRef = useRef(chatSettings);
  chatSettingsRef.current = chatSettings;
  const [showArchived, setShowArchived] = useState(false);
  const [searching, setSearching] = useState(false);
  const [forwarding, setForwarding] = useState<string | null>(null);
  const changeChat = async (other: string, next: Partial<ChatSetting>, done: string) => {
    if (!user) return;
    const { error } = await saveChatSetting(user.id, { other_id: other, muted: false, archived_at: null, ...settingOf(other), ...next });
    if (error) {
      console.error("[messages] Could not change the chat", error);
      toast({ title: tr("That didn't work"), description: tr("Try again."), variant: "destructive" });
      return;
    }
    await refetchChatSettings();
    sonnerToast.success(done);
  };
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
      toast({ title: tr("That didn't work"), description: tr("Try again."), variant: "destructive" });
      return;
    }
    await refetchRequests();
    if (choice === "accept") {
      await loadChatInfo(other);
      await markRead(other);
    } else {
      setSelectedChat(null);
      toast({ title: choice === "block" ? tr("Blocked") : tr("Request declined") });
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

  const loadReactions = useCallback(async (loaded: Message[], first: boolean) => {
    const ids = loaded.map((message) => message.id);
    const grouped: Record<string, MessageReaction[]> = {};
    for (let start = 0; start < ids.length; start += THREAD_PAGE) {
      const { data, error } = await supabase.from("message_reactions").select("message_id, user_id, emoji").in("message_id", ids.slice(start, start + THREAD_PAGE));
      if (error) console.error("[messages] Could not load reactions", error);
      for (const row of data ?? []) (grouped[row.message_id] ??= []).push(row);
    }
    setMessageReactions((prev) => first ? grouped : { ...grouped, ...prev });
  }, []);
  const { earlier, loadNewest, loadEarlier, search, goTo, answeredBy } = useThread<Message>({
    chat: selectedChat, messages, setMessages, onLoaded: loadReactions,
    query: (other) => db.from("messages").select("*")
      .or(`and(sender_id.eq.${user?.id},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${user?.id})`)
      .order("created_at", { ascending: false }),
  });
  const showEarlier = (back?: string) => (back ? goTo(back) : loadEarlier()).catch((error: unknown) => {
    console.error("[messages] Could not load earlier messages", error);
    toast({ title: tr("Couldn't load earlier messages"), description: tr("Try again."), variant: "destructive" });
  });
  useEffect(() => { setSearching(false); setForwarding(null); }, [selectedChat]);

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
    let timer = setTimeout(() => giveUp(tr("No answer")), 45000);
    let answered = false;
    const onStatus = (status?: string) => {
      if (status === "active" && !answered) {
        answered = true;
        clearTimeout(timer);
        timer = setTimeout(() => giveUp(tr("Couldn't connect the call")), 30000);
      }
      if (status !== "rejected" || handled) return;
      handled = true;
      setActiveCall((call) => (call?.sessionId === ringingCallId ? null : call));
      toast({ title: tr("Call declined") });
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
        }
        if (msg.sender_id !== selectedChat && !chatSettingsRef.current.some((setting) => setting.other_id === msg.sender_id && setting.muted)) {
          const sender = profiles?.find(p => p.id === msg.sender_id);
          toast({ title: tr("New message from {username}", { username: sender?.username || tr("someone") }), description: messagePreview(msg.content).substring(0, 80) });
        }
        // AI auto-reply on the user's behalf when enabled for this chat
        if (aiChats.has(msg.sender_id) && !msg.content.startsWith("[")) {
          try {
            const { data: history } = await supabase
              .from("messages")
              .select("sender_id, content, created_at")
              .or(`and(sender_id.eq.${user.id},receiver_id.eq.${msg.sender_id}),and(sender_id.eq.${msg.sender_id},receiver_id.eq.${user.id})`)
              .order("created_at", { ascending: false })
              .limit(20);
            const convo = (history || []).reverse().map((m: any) => ({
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
      const loaded = await loadNewest(selectedChat).catch((error: unknown) => {
        console.error("[messages] Could not load the chat", error);
        toast({ title: tr("Couldn't load this chat"), description: tr("Check your connection and open it again."), variant: "destructive" });
        return true;
      });
      if (!loaded) return;
      if (!(await stateLoaded)?.request) await markRead(selectedChat);
    };
    void fetchMessages();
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
      // They edited a message, or read one of yours.
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "messages", filter: `sender_id=eq.${selectedChat}` }, ({ new: next }) => applyUpdate(next as Message))
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "messages", filter: `receiver_id=eq.${selectedChat}` }, ({ new: next }) => applyUpdate(next as Message))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, selectedChat, loadChatInfo, markRead, applyUpdate, loadNewest]);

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
      toast({ title: tr("Couldn't react to that message"), variant: "destructive" });
    }
  };

  const insertMessage = async (content: string) => {
    if (!selectedChat || !user) return false;
    const { data: sent, error } = await supabase.from("messages").insert({ sender_id: user.id, receiver_id: selectedChat, content, reply_to: replyTo?.id ?? null }).select().single();
    if (error) { console.error("[messages] Could not send", error); toast({ title: tr("Couldn't send your message"), description: error.code === "P0001" ? errMessage(error) : tr("Try again."), variant: "destructive" }); void loadChatInfo(selectedChat); return false; }
    setReplyTo(null);
    // A photo or voice note can finish sending after you have opened another chat.
    if (selectedChatRef.current === selectedChat) setMessages((prev) => [...prev, sent]);
    setLastMessages((prev) => ({ ...prev, [selectedChat]: sent }));
    // Someone who hasn't accepted you yet hears about it once, from the database.
    if (chatState?.waiting) { await loadChatInfo(selectedChat); return true; }
    await supabase.from("notifications").insert({ user_id: selectedChat, from_user_id: user.id, type: "message", title: "New message", body: messagePreview(content, false).substring(0, 100) });
    return true;
  };

  const { uploading, isRecording, recordingTime, handleFileSelect, startRecording, stopRecording, cancelRecording } = useChatMedia(user?.id, insertMessage);

  const startEditing = (message: Message) => { setReplyTo(null); setEditing(message); setMessageText(message.content); };
  const sendMessage = async () => {
    const text = messageText;
    if (!text.trim() || sending.current) return;
    sending.current = true;
    if (editing) {
      const { data, error } = await db.rpc("edit_message", { _type: "message", _id: editing.id, _text: text });
      sending.current = false;
      if (error) { console.error("[messages] Could not edit", error); toast({ title: tr("Couldn't change your message"), description: error.code === "P0001" ? errMessage(error) : tr("Try again."), variant: "destructive" }); return; }
      applyUpdate({ id: editing.id, content: text, edited_at: data as string });
      stopEditing();
      return;
    }
    if (await insertMessage(text)) setMessageText((current) => (current === text ? "" : current));
    sending.current = false;
  };

  /** Takes a message off the screen and refreshes the chat list. Also used when the other person unsends one. */
  const dropMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((message) => message.id !== id));
    setReplyTo((current) => (current?.id === id ? null : current));
    stopEditing(id);
    if (Object.values(lastMessagesRef.current).some((message) => message.id === id)) setListVersion((version) => version + 1);
  }, [stopEditing]);

  const unsend = async (id: string) => {
    if (!window.confirm(tr("Unsend this message? It disappears for both of you, but they may have already read it."))) return;
    try {
      await deleteMyContent("message", id);
      dropMessage(id);
    } catch (error) {
      console.error("[messages] Could not unsend", error);
      toast({ title: tr("Couldn't unsend that message"), description: tr("Try again."), variant: "destructive" });
    }
  };

  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel(`unsent-${user.id}`)
      .on("postgres_changes", { event: "DELETE", schema: "pixel", table: "messages" }, ({ old }) => dropMessage((old as { id: string }).id))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user, dropMessage]);

  const startCall = async (type: "audio" | "video") => {
    if (!selectedChat || !user) return;
    if (groupCall.groupId) { toast({ title: tr("You're in a group call"), description: tr("Leave it first, then call.") }); return; }
    const sessionId = crypto.randomUUID();
    currentCallId.current = sessionId;
    callConnected.current = false;
    setActiveCall({ type, isCaller: true, sessionId });
    const { error } = await supabase.from("call_sessions").insert({ id: sessionId, caller_id: user.id, receiver_id: selectedChat, call_type: type, status: "ringing" });
    if (error) {
      console.error("[messages] Could not start call", error);
      setActiveCall(null);
      if (error.code === "42501") toast({ title: tr("You can't call {username}", { username: selectedProfile?.username ?? tr("this person") }), description: tr("They choose who can call them. You can still send a message.") });
      else toast({ title: tr("Call failed"), description: tr("Could not start the call. Try again."), variant: "destructive" });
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
  const archivedIds = new Set(chatSettings.filter((setting) => isArchived(setting, shownLast(setting.other_id)?.created_at)).map((setting) => setting.other_id));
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
    if (profile.is_deactivated) return false;
    if (showRequests && !pendingIds.includes(profile.id)) return false;
    const query = searchText.trim().toLowerCase();
    // Searching looks through archived chats too.
    if (!showRequests && !query && archivedIds.has(profile.id) !== showArchived) return false;
    return !query || `${profile.full_name || ""} ${profile.username}`.toLowerCase().includes(query);
  });
  const navigationItems = [
    { to: "/home", label: tr("Home"), icon: Home },
    { to: "/explore", label: tr("Explore"), icon: Compass },
    { to: "/messages", label: tr("Messages"), icon: MessageCircle },
    { to: "/notifications", label: tr("Notifications"), icon: Bell },
    { to: "/create", label: tr("Create"), icon: Plus },
    { to: "/live", label: tr("Live"), icon: Radio },
    { to: "/saved", label: tr("Grid"), icon: Grid2X2 },
    { to: user ? `/profile/${user.id}` : "/auth", label: tr("Profile"), icon: UserPlus },
  ];

  const requestsRow = showRequests ? (
    <button type="button" onClick={() => setShowRequests(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-white/[0.06]"><ArrowLeft className="h-4 w-4" />{tr("Message requests")}</button>
  ) : pendingIds.length > 0 && (
    <button type="button" onClick={() => setShowRequests(true)} className="flex w-full items-center gap-3 rounded-xl border border-fuchsia-300/20 bg-fuchsia-500/10 px-3 py-3 text-left hover:bg-fuchsia-500/15">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.08]"><MessageCircle className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{tr("Message requests")}</span><span className="block truncate text-xs text-zinc-400">{tr("From people you don't follow")}</span></span>
      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-500 px-1.5 text-[10px] font-bold text-white">{pendingIds.length}</span>
    </button>
  );

  const archivedShown = (profiles ?? []).filter((profile) => !profile.is_deactivated && archivedIds.has(profile.id)).length;
  const archivedRow = !showRequests && !searchText.trim() && (showArchived ? (
    <button type="button" onClick={() => setShowArchived(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-white/[0.06]"><ArrowLeft className="h-4 w-4" />{tr("Archived chats")}</button>
  ) : archivedShown > 0 && (
    <button type="button" onClick={() => setShowArchived(true)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.06]"><Archive className="h-4 w-4" /><span className="flex-1">{tr("Archived chats")}</span><span className="text-xs text-zinc-500">{archivedShown}</span></button>
  ));

  const conversationList = (
    <aside className={`min-h-0 flex-col border-white/10 bg-[#08080b]/65 lg:flex lg:border-r ${selectedChat ? "hidden" : "flex"} lg:w-[360px] lg:shrink-0`}>
      <div className="border-b border-white/10 bg-white/[0.03] p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{tr("Messages")}</h1>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => setShowGroups(true)} className="h-9 gap-1.5 border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10">
              <Users className="h-4 w-4" /><span>{tr("Groups")}</span>{groupBadge}
            </Button>
            <Button variant="ghost" size="icon" onClick={() => navigate("/people")} aria-label={tr("Start a new conversation")} className="text-zinc-300 hover:bg-fuchsia-400/10 hover:text-white">
              <UserPlus className="h-5 w-5" />
            </Button>
          </div>
        </div>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={tr("Search messages...")} className="h-10 rounded-xl border-white/10 bg-black/30 pl-9 text-sm placeholder:text-zinc-500 focus-visible:ring-fuchsia-400/50" />
        </label>
      </div>
      <div className="scrollbar-hide min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {requestsRow}{archivedRow}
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
                  {settingOf(profile.id)?.muted && <BellOff className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-label={tr("Muted")} />}
                </span>
                <span className="mt-0.5 block truncate text-xs text-zinc-400">@{profile.username} · {preview}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                {last && <span className="text-[10px] text-zinc-500">{new Date(last.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
                {unread > 0
                  ? <span className={`flex h-5 min-w-5 items-center justify-center rounded-full ${settingOf(profile.id)?.muted ? "bg-zinc-600" : "bg-fuchsia-500"} px-1.5 text-[10px] font-bold text-white`}>{unread}</span>
                  : last?.sender_id === user?.id && <CheckCheck className="h-3.5 w-3.5 text-zinc-500" />}
              </span>
            </button>
          );
        })}
        {filteredProfiles.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">{searchText ? tr("No conversations match your search.") : tr("No conversations yet. Find people to start chatting.")}</p>
        )}
      </div>
    </aside>
  );

  const setting = selectedChat ? settingOf(selectedChat) : undefined;
  const archived = !!selectedChat && archivedIds.has(selectedChat);
  const chatThread = (
    <section className={`min-h-0 min-w-0 flex-1 flex-col bg-[#09080c]/70 ${selectedChat ? "flex" : "hidden lg:flex"}`}>
      {selectedChat && selectedProfile ? (
        <>
          <header className="z-10 flex shrink-0 items-center justify-between border-b border-white/10 bg-[#111015]/80 px-3 py-3 backdrop-blur-xl sm:px-5">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Button variant="ghost" size="icon" aria-label={tr("Back to conversations")} className="h-9 w-9 shrink-0 text-zinc-300 hover:bg-white/10 lg:hidden" onClick={() => setSelectedChat(null)}>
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
                  {onlineIds.has(selectedChat) ? tr("Active now") : `@${selectedProfile.username}`}
                </span>
              </Link>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <Button variant={aiChats.has(selectedChat) ? "default" : "ghost"} size="icon" className={`hidden h-9 w-9 sm:inline-flex ${aiChats.has(selectedChat) ? "bg-gradient-to-r from-primary to-accent text-white" : "text-zinc-300 hover:bg-white/10 hover:text-white"}`} onClick={toggleAiForCurrentChat} title={tr("AI Mode — let Prime AI reply on your behalf")} aria-label={tr("Toggle AI replies")}>
                <Bot className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="hidden h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white sm:inline-flex" onClick={() => setShowBgPicker(!showBgPicker)} aria-label={tr("Chat background")}><Palette className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" onClick={() => startCall("audio")} aria-label={tr("Start voice call")}><Phone className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" onClick={() => startCall("video")} aria-label={tr("Start video call")}><Video className="h-4 w-4" /></Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-9 text-zinc-300 hover:bg-white/10 hover:text-white" aria-label={tr("More conversation options")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[200px] border-white/10 bg-[#15131a] text-zinc-100">
                  <DropdownMenuItem onSelect={() => setSearching(true)}><Search className="mr-2 h-4 w-4" />{tr("Search in chat")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void changeChat(selectedChat, { muted: !setting?.muted }, setting?.muted ? tr("You'll get notifications from this chat") : tr("Muted. They won't be told."))}>
                    {setting?.muted ? <Bell className="mr-2 h-4 w-4" /> : <BellOff className="mr-2 h-4 w-4" />}{setting?.muted ? tr("Turn on notifications") : tr("Mute notifications")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => { void changeChat(selectedChat, { archived_at: archived ? null : new Date().toISOString() }, archived ? tr("Chat moved back to your list") : tr("Chat archived")); if (!archived) setSelectedChat(null); }}>
                    {archived ? <ArchiveRestore className="mr-2 h-4 w-4" /> : <Archive className="mr-2 h-4 w-4" />}{archived ? tr("Unarchive chat") : tr("Archive chat")}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" onSelect={() => setShowBgPicker(!showBgPicker)}><Palette className="mr-2 h-4 w-4" />{tr("Chat background")}</DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" onSelect={toggleAiForCurrentChat}><Bot className="mr-2 h-4 w-4" />{aiChats.has(selectedChat) ? tr("Turn off AI replies") : tr("Turn on AI replies")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {searching && <ChatSearch search={search} nameOf={(id) => id === user?.id ? tr("You") : selectedProfile.username} onPick={(message) => showEarlier(message.id)} onClose={() => setSearching(false)} />}

          {aiChats.has(selectedChat) && (
            <div className="shrink-0 border-b border-white/10 bg-gradient-to-r from-fuchsia-500/10 to-rose-500/10 px-3 py-2 text-center text-[11px] text-zinc-300">
              <Bot className="mr-1 inline h-3.5 w-3.5" /> {tr("AI replies are enabled for this conversation.")}
            </div>
          )}

          {showBgPicker && (
            <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-white/10 bg-white/[0.03] p-3">
              {CHAT_BACKGROUNDS.map((bg) => (
                <button key={bg.name} onClick={() => { setChatBg(bg.value); setShowBgPicker(false); }} className={`h-10 w-10 shrink-0 rounded-lg border-2 ${chatBg === bg.value ? "border-fuchsia-300" : "border-white/10"}`} style={{ background: bg.value || "#09080c" }} title={bg.name} aria-label={tr("{name} chat background", { name: bg.name })} />
              ))}
            </div>
          )}

          <div data-thread onLoadCapture={keepAtEnd} className="scrollbar-hide flex-1 space-y-4 overflow-y-auto px-3 py-5 sm:px-6" style={{ background: chatBg || "radial-gradient(ellipse at 68% 42%, hsl(var(--primary) / 0.1), transparent 54%), radial-gradient(ellipse at 5% 90%, hsl(var(--accent) / 0.07), transparent 44%), #09080c" }}>
            {earlier !== "no" && <button type="button" disabled={earlier === "loading"} onClick={() => void showEarlier()} className="mx-auto flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/10">
              {earlier === "loading" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{tr("Show earlier messages")}
            </button>}
            {messages.map((message) => {
              const own = message.sender_id === user?.id;
              const answered = message.reply_to ? answeredBy(message) : undefined;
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
                        aria-label={tr("React to message")}
                        aria-expanded={reactingTo === message.id}
                        className={`rounded-full p-1.5 text-zinc-400 transition-opacity hover:bg-white/10 hover:text-amber-200 focus:opacity-100 ${reactingTo === message.id ? "opacity-100" : "opacity-60 sm:opacity-0 sm:group-hover:opacity-100"}`}
                      >
                        <Smile className="h-4 w-4" />
                      </button>
                      {reactingTo === message.id && (
                        <div role="menu" aria-label={tr("Choose a reaction")} className={`absolute bottom-full mb-1 flex gap-0.5 rounded-full border border-white/10 bg-[#15131a]/95 px-1.5 py-1 shadow-xl backdrop-blur-xl ${own ? "right-0" : "left-0"}`}>
                          {MESSAGE_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              role="menuitem"
                              onClick={() => void reactToMessage(message.id, emoji)}
                              aria-label={tr("React with {emoji}", { emoji })}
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
                      {message.forwarded && <p className="mb-1 flex items-center gap-1 text-[11px] italic opacity-70"><Forward className="h-3 w-3" />{tr("Forwarded")}</p>}
                      {message.reply_to && answered !== undefined && <ReplyQuote name={answered && (answered.sender_id === user?.id ? tr("You") : selectedProfile.username)} content={answered?.content} onGo={() => void showEarlier(message.reply_to!)} />}
                      <MessageContent content={message.content} own={own} />
                    </div>
                    {(messageReactions[message.id]?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setReactingTo(message.id)}
                        aria-label={tr("Reactions: {map}", { map: messageReactions[message.id].map((reaction) => reaction.emoji).join(" ") })}
                        className={`-mt-2 flex items-center gap-0.5 rounded-full border border-white/10 bg-[#1b1920] px-1.5 py-0.5 text-xs shadow ${own ? "mr-2 self-end" : "ml-2 self-start"}`}
                      >
                        {[...new Set(messageReactions[message.id].map((reaction) => reaction.emoji))].join("")}
                        {messageReactions[message.id].length > 1 && <span className="pl-0.5 text-[10px] text-zinc-400">{messageReactions[message.id].length}</span>}
                      </button>
                    )}
                    <span className={`mt-1 flex flex-wrap items-center gap-x-1 px-1 text-[11px] text-zinc-400 ${own ? "justify-end" : ""}`}>
                      {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {message.edited_at && <span>{tr("Edited")}</span>}
                      {own && <CheckCheck className={`h-3.5 w-3.5 ${message.read_at ? "text-fuchsia-300" : "text-zinc-500"}`} aria-label={message.read_at ? tr("Read") : tr("Sent")} />}
                      {!chatState?.request && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => { if (editing) stopEditing(); setReplyTo(message); }}>{tr("Reply")}</button>}
                      {!chatState?.request && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => setForwarding(message.content)}>{tr("Forward##button")}</button>}
                      {own && canEdit(message) && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => startEditing(message)}>{tr("Edit")}</button>}
                      {own && <button type="button" className="ml-1 py-1 hover:text-zinc-300" onClick={() => void unsend(message.id)}>{tr("Unsend")}</button>}
                      <ReportButton type="message" id={message.id} ownerId={message.sender_id} className="ml-1 hover:text-zinc-300">{tr("Report")}</ReportButton>
                    </span>
                  </div>
                </div>
              );
            })}
            {messages.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">{tr("Say hello to start the conversation.")}</p>}
          </div>

          <input ref={fileInputRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleFileSelect} />
          <GifPicker open={gifOpen} onOpenChange={setGifOpen} onPick={(url) => void insertMessage(`[gif]${url}`)} />
          <footer className="shrink-0 border-t border-white/10 bg-[#111015]/85 px-3 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur-xl sm:px-5">
            {!chatState ? <div className="h-[54px]" /> : chatState.request ? <RequestBar key={selectedChat} name={selectedProfile.username} onAnswer={answerRequest} /> : isRecording ? (
              <div className="flex items-center gap-2">
                <Button onClick={cancelRecording} size="icon" variant="ghost" className="rounded-full text-zinc-300"><X className="h-5 w-5" /></Button>
                <div className="flex flex-1 items-center gap-2 rounded-full bg-rose-500/10 px-4 py-2 text-sm"><span className="h-3 w-3 animate-pulse rounded-full bg-rose-500" />{tr("Recording... {recordingTime}s", { recordingTime })}</div>
                <Button onClick={stopRecording} size="icon" variant="destructive" className="rounded-full"><Send className="h-5 w-5" /></Button>
              </div>
            ) : (
              <>
              {chatState.waiting && <WaitingNote name={selectedProfile.username} left={chatState.left} />}
              {replyTo && <ReplyBar name={replyTo.sender_id === user?.id ? "yourself" : selectedProfile.username} content={replyTo.content} onCancel={() => setReplyTo(null)} />}
              {editing && <EditBar content={editing.content} onCancel={() => stopEditing()} />}
              {peerTyping && <p className="px-3 pb-1 text-xs italic text-fuchsia-200" aria-live="polite">{tr("typing…")}</p>}
              <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] p-1.5 shadow-[0_0_24px_rgba(217,70,239,0.08)] focus-within:border-fuchsia-300/40">
                {!chatState.waiting && <><Button variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} disabled={uploading} aria-label={tr("Attach photo or video")} className="h-9 w-9 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setGifOpen(true)} aria-label={tr("GIF")} className="h-8 w-8 shrink-0 rounded-lg text-[10px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-white">{tr("GIF")}</Button></>}
                <Input value={messageText} onChange={(event) => { setMessageText(event.target.value); announceTyping(); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} disabled={chatState.waiting && chatState.left === 0 && !editing} placeholder={tr("Type a message...")} aria-label={tr("Type a message")} className="h-10 min-w-0 flex-1 border-0 bg-transparent px-2 text-sm text-white shadow-none placeholder:text-zinc-500 focus-visible:ring-0" />
                <Button variant="ghost" size="icon" onClick={() => setMessageText((text) => `${text}${text ? " " : ""}😊`)} aria-label={tr("Add emoji")} className="h-8 w-8 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-amber-200"><Smile className="h-4 w-4" /></Button>
                <Button onClick={() => void sendMessage()} disabled={!messageText.trim() || uploading} aria-label={editing ? tr("Save changes") : tr("Send message")} className="h-9 shrink-0 rounded-full bg-gradient-to-r from-fuchsia-500 via-rose-500 to-amber-400 px-4 text-white shadow-[0_0_16px_rgba(217,70,239,0.22)] hover:opacity-90">
                  <span className="hidden sm:inline">{editing ? tr("Save") : tr("Send")}</span><Send className="h-4 w-4 sm:ml-2" />
                </Button>
                {!chatState.waiting && <Button variant="ghost" size="icon" onClick={startRecording} disabled={uploading} aria-label={tr("Record voice message")} className="h-9 w-9 shrink-0 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><Mic className="h-4 w-4" /></Button>}
              </div>
              </>
            )}
          </footer>
        </>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-4 text-center text-zinc-400 lg:flex">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-fuchsia-300/20 bg-white/[0.04] shadow-[0_0_40px_rgba(217,70,239,0.12)]"><MessageCircle className="h-9 w-9 text-fuchsia-200" /></div>
          <div><h2 className="text-lg font-semibold text-zinc-100">{tr("Your messages")}</h2><p className="mt-1 text-sm">{tr("Choose a conversation or start a new one.")}</p></div>
          <Button onClick={() => navigate("/people")} className="bg-gradient-to-r from-fuchsia-500 to-rose-500 text-white"><UserPlus className="mr-2 h-4 w-4" />{tr("New message")}</Button>
        </div>
      )}
    </section>
  );

  const shellNavigation = (
    <aside className="hidden h-full w-[220px] shrink-0 flex-col border-r border-white/10 bg-[#07070a]/80 px-3 py-6 lg:flex">
      <Link to="/home" aria-label={tr("PIXEL Home")} className="mb-8 px-3"><Logo /></Link>
      <nav className="flex flex-col gap-1" aria-label={tr("Main navigation")}>
        {navigationItems.map(({ to, label, icon: Icon }) => (
          <Link key={label} to={to} aria-current={to === "/messages" ? "page" : undefined} className={`flex h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors ${to === "/messages" ? "border border-rose-300/20 bg-gradient-to-r from-fuchsia-500/25 to-rose-500/15 text-white shadow-[0_0_20px_rgba(217,70,239,0.12)]" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"}`}>
            <Icon className="h-5 w-5" />{label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto space-y-1">
        <Link to="/settings" className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><Settings className="h-5 w-5" />{tr("Settings")}</Link>
        <Link to="/about" className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><CircleHelp className="h-5 w-5" />{tr("Help")}</Link>
      </div>
    </aside>
  );

  return (
    <div className="relative z-10 flex h-[100dvh] w-full overflow-hidden bg-[#050505] text-white">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-0 bg-[radial-gradient(ellipse_at_68%_45%,hsl(var(--primary)/0.12),transparent_42%),radial-gradient(ellipse_at_12%_82%,hsl(var(--accent)/0.08),transparent_38%),radial-gradient(ellipse_at_88%_100%,hsl(var(--spark)/0.05),transparent_30%)]" />
      {shellNavigation}
      <main className="relative z-10 flex min-h-0 min-w-0 flex-1">
        <div className={`flex min-h-0 w-full flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:hidden ${selectedChat ? "hidden" : "flex"}`}>
          <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0b0a0e]/85 px-4 py-3 backdrop-blur-xl">
            <div className="flex items-center gap-3"><Button variant="ghost" size="icon" aria-label={tr("Back home")} onClick={() => navigate("/home")} className="text-zinc-300"><ArrowLeft className="h-5 w-5" /></Button><h1 className="text-xl font-semibold">{tr("Messages")}</h1></div>
            <div className="flex items-center gap-1"><Button variant="outline" size="sm" onClick={() => setShowGroups(true)} className="border-white/10 bg-white/[0.04] text-zinc-200"><Users className="mr-1.5 h-4 w-4" />{tr("Groups")}{groupBadge}</Button><Button variant="ghost" size="icon" aria-label={tr("New message")} onClick={() => navigate("/people")} className="text-zinc-300"><UserPlus className="h-5 w-5" /></Button></div>
          </header>
          <div className="border-b border-white/10 px-4 py-3"><label className="relative block"><Search className="absolute left-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" /><Input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={tr("Search messages...")} className="h-10 rounded-xl border-white/10 bg-white/[0.04] pl-9 text-white placeholder:text-zinc-500" /></label></div>
          <div className="scrollbar-hide min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {requestsRow}{archivedRow}
        {filteredProfiles.map((profile) => {
              const last = shownLast(profile.id);
              const unread = last ? unreadCounts[profile.id] ?? 0 : 0;
              const preview = last ? messagePreview(last.content) : `@${profile.username}`;
              return <button key={profile.id} onClick={() => setSelectedChat(profile.id)} className="flex w-full items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-left hover:bg-white/[0.07]">
                <span className="relative shrink-0"><Avatar className="h-12 w-12"><AvatarImage src={profile.avatar_url || undefined} alt="" /><AvatarFallback>{profile.username[0]?.toUpperCase()}</AvatarFallback></Avatar><span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#111015] ${onlineIds.has(profile.id) ? "bg-emerald-400" : "bg-amber-400"}`} /></span>
                <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5"><span className="truncate text-sm font-semibold">{profile.full_name || profile.username}</span>{settingOf(profile.id)?.muted && <BellOff className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-label={tr("Muted")} />}</span><span className="mt-1 block truncate text-xs text-zinc-400">{preview}</span></span>
                <span className="flex shrink-0 flex-col items-end gap-1">{last && <span className="text-[10px] text-zinc-500">{new Date(last.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}{unread > 0 && <span className={`flex h-5 min-w-5 items-center justify-center rounded-full ${settingOf(profile.id)?.muted ? "bg-zinc-600" : "bg-fuchsia-500"} px-1.5 text-[10px] font-bold`}>{unread}</span>}</span>
              </button>;
            })}
            {filteredProfiles.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">{searchText ? tr("No conversations match your search.") : tr("No conversations yet. Find people to start chatting.")}</p>}
          </div>
        </div>
        <div className={`hidden min-h-0 min-w-0 flex-1 lg:flex ${selectedChat ? "lg:flex" : ""}`}>
          {conversationList}
          {chatThread}
        </div>
        {selectedChat && <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:hidden">{chatThread}</div>}
      </main>

      {!selectedChat && <BottomNav />}
      <ForwardDialog content={forwarding} userId={user?.id} onClose={() => { setForwarding(null); setListVersion((version) => version + 1); }} />

      {activeCall && user && selectedChat && (
        <CallOverlay user={user} remoteUserId={selectedChat} callType={activeCall.type} selectedProfile={selectedProfile} isCaller={activeCall.isCaller} onEnd={endCall} onConnected={() => { callConnected.current = true; }} />
      )}
    </div>
  );
};

export default Messages;
