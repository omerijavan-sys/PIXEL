import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Flag, Loader2, Radio, Send, Users, Video } from "lucide-react";
import { ReplayList, ReplayPlayer, SaveReplay } from "@/components/LiveReplays";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useLiveStream } from "@/hooks/useLiveStream";
import { tr, trText } from "@/lib/i18n";
import { canRecordLive } from "@/lib/live-recorder";
import { loadReplays } from "@/lib/live-replays";

type LiveStream = Tables<"live_streams">;
type Profile = Pick<Tables<"profiles">, "id" | "username" | "full_name" | "avatar_url">;
type ChatMessage = Tables<"live_stream_messages">;
type StreamCard = { stream: LiveStream; host: Profile | null };

// A see-through poster: without one Android draws a grey play circle while a video has no picture yet.
const NO_POSTER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const Live = () => {
  const { user, loading: authLoading } = useAuth();
  const {
    streamId,
    role,
    localVideoRef,
    remoteVideoRef,
    connected,
    error: callError,
    startBroadcast,
    joinBroadcast,
    leaveBroadcast,
    recording,
    clearRecording,
  } = useLiveStream(user?.id ?? "");
  // /live?replay=… opens one, so it can be sent to somebody.
  const [params, setParams] = useSearchParams();
  const replayId = params.get("replay");
  const client = useQueryClient();
  const { data: replay, isError: replayFailed } = useQuery({
    queryKey: ["live-replays", replayId], enabled: !!replayId && !!user, queryFn: async () => (await loadReplays(replayId!))[0] ?? null,
  });
  const openReplay = (id: string | null) => { setParams(id ? { replay: id } : {}); if (id) window.scrollTo({ top: 0 }); };
  const [streams, setStreams] = useState<StreamCard[]>([]);
  const [activeStream, setActiveStream] = useState<StreamCard | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [loadingStreams, setLoadingStreams] = useState(true);
  const [starting, setStarting] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadStreams = useCallback(async () => {
    const { data: liveRows, error: streamsError } = await supabase
      .from("live_streams")
      .select("*")
      .eq("status", "live")
      .gt("heartbeat_at", new Date(Date.now() - 60000).toISOString())
      .order("created_at", { ascending: false })
      .limit(30);
    if (streamsError) throw streamsError;

    const hostIds = [...new Set((liveRows ?? []).map((stream) => stream.host_id))];
    const { data: profiles, error: profilesError } = hostIds.length
      ? await supabase.from("profiles").select("id, username, full_name, avatar_url").in("id", hostIds)
      : { data: [], error: null };
    if (profilesError) throw profilesError;
    const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
    setStreams((liveRows ?? []).map((stream) => ({ stream, host: profileById.get(stream.host_id) ?? null })));
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        await loadStreams();
      } catch (loadError) {
        console.error("[live-stream] Could not load streams", loadError);
        if (active) toast.error(tr("Could not load live streams."));
      } finally {
        if (active) setLoadingStreams(false);
      }
    };
    void refresh();
    const channel = supabase
      .channel("live-stream-directory")
      .on("postgres_changes", { event: "*", schema: "pixel", table: "live_streams" }, () => {
        void refresh();
      })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [loadStreams]);

  useEffect(() => {
    if (!activeStream || !streamId) {
      setMessages([]);
      return;
    }

    let active = true;
    const loadMessages = async () => {
      const { data, error: messagesError } = await supabase
        .from("live_stream_messages")
        .select("*")
        .eq("stream_id", streamId)
        .order("created_at", { ascending: true })
        .limit(100);
      if (messagesError) throw messagesError;
      if (active) setMessages(data ?? []);
    };
    void loadMessages().catch((loadError: unknown) => {
      console.error("[live-stream] Could not load chat", loadError);
      if (active) toast.error(tr("Could not load live chat."));
    });

    const channel = supabase
      .channel(`live-room-${streamId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "pixel",
        table: "live_stream_messages",
        filter: `stream_id=eq.${streamId}`,
      }, (change) => {
        const incoming = change.new as ChatMessage;
        setMessages((current) => current.some((existing) => existing.id === incoming.id)
          ? current
          : [...current, incoming].slice(-100));
      })
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "pixel",
        table: "live_streams",
        filter: `id=eq.${streamId}`,
      }, (change) => {
        const updated = change.new as LiveStream;
        if (updated.status === "ended" && role === "viewer") {
          toast.info(tr("This live stream has ended."));
          void leaveBroadcast().catch((leaveError: unknown) => {
            console.error("[live-stream] Could not leave ended stream", leaveError);
          });
          setActiveStream(null);
          void loadStreams();
        }
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [activeStream, streamId, role, leaveBroadcast, loadStreams]);

  const handleStart = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || starting) return;
    if (!title.trim()) return toast.error(tr("Add a title for your live stream."));
    setStarting(true);
    let liveStarted = false;
    try {
      const createdId = await startBroadcast(title);
      liveStarted = true;
      const { data: stream, error: streamError } = await supabase
        .from("live_streams")
        .select("*")
        .eq("id", createdId)
        .single();
      if (streamError) throw streamError;
      setActiveStream({ stream, host: null });
      setTitle("");
      toast.success(tr("You’re live. Your followers can join."));
      void loadStreams().catch((loadError: unknown) => {
        console.error("[live-stream] Could not refresh stream directory", loadError);
      });
    } catch (startError) {
      if (liveStarted) {
        try {
          await leaveBroadcast();
        } catch (cleanupError) {
          console.error("[live-stream] Could not stop stream after startup failed", cleanupError);
        }
      }
      console.error("[live-stream] Could not start stream", startError);
      toast.error(startError instanceof Error ? trText(startError.message) : tr("Could not start your live stream."));
    } finally {
      setStarting(false);
    }
  };

  const handleJoin = async ({ stream, host }: StreamCard) => {
    if (joiningId) return;
    setJoiningId(stream.id);
    try {
      await joinBroadcast(stream);
      setActiveStream({ stream, host });
    } catch (joinError) {
      console.error("[live-stream] Could not join stream", joinError);
      toast.error(joinError instanceof Error ? trText(joinError.message) : tr("Could not join this live stream."));
      void loadStreams();
    } finally {
      setJoiningId(null);
    }
  };

  const handleLeave = async () => {
    try {
      await leaveBroadcast();
      setActiveStream(null);
      setMessages([]);
      await loadStreams();
    } catch (leaveError) {
      console.error("[live-stream] Could not leave stream", leaveError);
      toast.error(leaveError instanceof Error ? trText(leaveError.message) : tr("Could not leave the live stream."));
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const content = message.trim();
    if (!user || !streamId || !content || sending) return;
    setSending(true);
    const { error: sendError } = await supabase.from("live_stream_messages").insert({
      stream_id: streamId,
      user_id: user.id,
      content,
    });
    setSending(false);
    if (sendError) {
      toast.error(trText(sendError.message));
      return;
    }
    setMessage("");
  };

  useEffect(() => {
    if (callError) toast.error(callError);
  }, [callError]);

  // The room can close from the other side, for example when a moderator ends it.
  useEffect(() => {
    if (activeStream && !role && !starting && !joiningId) setActiveStream(null);
  }, [activeStream, role, starting, joiningId]);

  const activeHostName = activeStream?.host?.username ?? (role === "host" ? tr("You") : tr("Creator"));

  return (
    <div className="min-h-screen pb-24 relative z-10">
      <Header />
      <main className="container mx-auto max-w-5xl px-4 py-6">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-full bg-primary/10 p-3 text-primary"><Radio className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl font-bold">{tr("Live on PIXEL")}</h1>
            <p className="text-sm text-muted-foreground">{tr("Small, follower-only video rooms for up to four viewers.")}</p>
          </div>
        </div>

        {!authLoading && !user && (
          <Card className="mb-6 flex flex-col items-center gap-3 p-8 text-center">
            <p>{tr("Sign in to start a live stream or watch creators you follow.")}</p>
            <Button asChild><Link to="/auth">{tr("Sign in")}</Link></Button>
          </Card>
        )}

        {user && !activeStream && replayId && (replay
          ? <ReplayPlayer key={replay.id} replay={replay} userId={user.id} onClose={() => openReplay(null)}
              onDeleted={() => { openReplay(null); void client.invalidateQueries({ queryKey: ["live-replays"] }); }} />
          : (replay === null || replayFailed) && (
            <Card className="mb-8 p-6 text-center text-sm">
              <p className="font-medium">{tr("This replay isn't available")}</p>
              <p className="mt-1 text-muted-foreground">{tr("It may have been deleted, or it's only for the host's followers.")}</p>
            </Card>
          ))}
        {user && !activeStream && (
          <Card className="mb-8 p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Video className="h-5 w-5" /> {tr("Start a live stream")}</h2>
            <form onSubmit={handleStart} className="flex flex-col gap-3 sm:flex-row">
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={100}
                placeholder={tr("What are you going live about?")}
                aria-label={tr("Live stream title")}
                disabled={starting}
              />
              <Button type="submit" disabled={starting || authLoading}>
                {starting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Radio className="me-2 h-4 w-4" />}
                {tr("Go live")}
              </Button>
            </form>
            {canRecordLive() && <p className="mt-2 text-xs text-muted-foreground">{tr("When you finish, you can share a replay or delete it. Until then it stays on your phone.")}</p>}
            <p className="mt-2 text-xs text-muted-foreground">{tr("Camera and microphone access are required. Only people who follow you can join; your stream supports up to four viewers.")}</p>
          </Card>
        )}

        {user && recording && <SaveReplay key={recording.streamId} userId={user.id} recording={recording} onDone={clearRecording} />}

        {activeStream && role && (
          <section className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
            <Card className="overflow-hidden">
              <div className="relative aspect-video bg-black">
                {role === "host" ? (
                  <video ref={localVideoRef} autoPlay muted playsInline poster={NO_POSTER} disablePictureInPicture className="h-full w-full object-contain" />
                ) : (
                  <video ref={remoteVideoRef} autoPlay playsInline poster={NO_POSTER} disablePictureInPicture className="h-full w-full object-contain" />
                )}
                {!connected && role === "viewer" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white">
                    <Loader2 className="h-7 w-7 animate-spin" />
                    <span className="text-sm">{tr("Connecting to {activeHostName}…", { activeHostName })}</span>
                  </div>
                )}
                <span className="absolute start-3 top-3 flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-white" /> LIVE
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{activeStream.stream.title}</h2>
                  <p className="text-sm text-muted-foreground">{role === "host" ? tr("You’re streaming to your followers") : tr("Live with {activeHostName}", { activeHostName })}</p>
                </div>
                <ReportButton type="live_stream" id={activeStream.stream.id} ownerId={activeStream.stream.host_id} className="ms-auto shrink-0 p-2 text-muted-foreground hover:text-foreground"><Flag className="h-5 w-5" /></ReportButton>
                <Button variant={role === "host" ? "destructive" : "outline"} onClick={() => void handleLeave()}>
                  {role === "host" ? tr("End stream") : tr("Leave")}
                </Button>
              </div>
              <p className="flex items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {tr("Peer-to-peer video is designed for small rooms; connection quality depends on participants’ networks.")}
              </p>
            </Card>

            <Card className="flex min-h-[360px] flex-col overflow-hidden">
              <h2 className="border-b p-4 font-semibold">{tr("Live chat")}</h2>
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.map((chatMessage) => (
                  <div key={chatMessage.id} className="flex items-start justify-between gap-2 text-sm">
                    <p className="min-w-0 break-words">
                      <span className="me-2 font-semibold">{chatMessage.user_id === user?.id ? tr("You") : tr("Viewer")}</span>
                      {chatMessage.content}
                    </p>
                    <ReportButton type="live_message" id={chatMessage.id} ownerId={chatMessage.user_id} className="p-1 text-muted-foreground hover:text-foreground"><Flag className="h-3.5 w-3.5" /></ReportButton>
                  </div>
                ))}
                {messages.length === 0 && <p className="text-sm text-muted-foreground">{tr("Start the conversation.")}</p>}
              </div>
              {role === "viewer" && <p className="px-4 pb-2 text-xs text-muted-foreground">{tr("The host can share a replay afterwards, with this chat.")}</p>}
              <form onSubmit={sendMessage} className="flex gap-2 border-t p-3">
                <Input
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  maxLength={500}
                  placeholder={tr("Say something…")}
                  aria-label={tr("Chat message")}
                  disabled={sending}
                />
                <Button type="submit" size="icon" aria-label={tr("Send message")} disabled={sending || !message.trim()}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </form>
            </Card>
          </section>
        )}

        <section>
          <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Users className="h-5 w-5" /> {tr("Live now")}</h2>
          {loadingStreams ? (
            <div className="flex justify-center py-10"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>
          ) : streams.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="font-medium">{tr("No one you follow is live right now.")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{tr("Follow creators to see their live streams here.")}</p>
              <Button asChild variant="outline" className="mt-4"><Link to="/people">{tr("Discover people")}</Link></Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {streams.map(({ stream, host }) => (
                <Card key={stream.id} className="flex items-center gap-3 p-4">
                  <Avatar>
                    <AvatarImage src={host?.avatar_url ?? undefined} />
                    <AvatarFallback>{host?.username?.[0]?.toUpperCase() ?? "P"}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{stream.title}</p>
                    <p className="truncate text-sm text-muted-foreground">{host?.username ?? tr("PIXEL creator")}</p>
                  </div>
                  {user && (
                    <Button size="sm" onClick={() => void handleJoin({ stream, host })} disabled={!!joiningId || !!activeStream}>
                      {joiningId === stream.id ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Join")}
                    </Button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </section>
        {user && !activeStream && <ReplayList openId={replayId} onOpen={openReplay} />}
      </main>
      <BottomNav />
    </div>
  );
};

export default Live;
