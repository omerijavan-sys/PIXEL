import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { iceConfiguration, prepareIce } from "@/lib/ice";
import { tr } from "@/lib/i18n";
import { LiveRecorder, type LiveRecording } from "@/lib/live-recorder";

type LiveStream = Tables<"live_streams">;
type Signal = Tables<"live_stream_signals">;
type SignalType = "join" | "offer" | "answer" | "ice";
type Role = "host" | "viewer";

export function useLiveStream(userId: string) {
  const [streamId, setStreamId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState<LiveRecording | null>(null);
  // Callback refs: the host's video appears only after the stream has started, so it has to pick the stream up
  // when it mounts. With plain refs the camera was set before the video existed, and the host saw black.
  const localVideoEl = useRef<HTMLVideoElement | null>(null);
  const remoteVideoEl = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const attach = (el: HTMLVideoElement | null, stream: MediaStream | null) => {
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (!stream) return;
    // Some phones refuse the first play() because the camera has no picture yet, so ask again once it has one.
    // A video that never starts shows Android's grey play circle instead of the camera.
    const play = () => { void el.play().catch(() => { /* autoplay with sound may wait for a tap */ }); };
    el.onloadedmetadata = play;
    el.oncanplay = () => { if (el.paused) play(); };
    play();
  };
  const localVideoRef = useCallback((el: HTMLVideoElement | null) => { localVideoEl.current = el; attach(el, localStreamRef.current); }, []);
  const remoteVideoRef = useCallback((el: HTMLVideoElement | null) => { remoteVideoEl.current = el; attach(el, remoteStreamRef.current); }, []);
  const streamIdRef = useRef<string | null>(null);
  const roleRef = useRef<Role | null>(null);
  const hostMediaRef = useRef<MediaStream | null>(null);
  const hostIdRef = useRef<string | null>(null);
  const signalChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const viewerPeerRef = useRef<RTCPeerConnection | null>(null);
  const hostPeersRef = useRef(new Map<string, RTCPeerConnection>());
  const pendingIceRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handleSignalRef = useRef<(signal: Signal) => Promise<void>>(async () => {});
  const recorderRef = useRef<LiveRecorder | null>(null);
  const leaveRef = useRef<(keep?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    localStreamRef.current = localStream;
    attach(localVideoEl.current, localStream);
  }, [localStream]);

  useEffect(() => {
    remoteStreamRef.current = remoteStream;
    attach(remoteVideoEl.current, remoteStream);
  }, [remoteStream]);

  const sendSignal = useCallback(async (recipientId: string, signalType: SignalType, payload: Record<string, unknown> = {}) => {
    const activeStreamId = streamIdRef.current;
    if (!activeStreamId) throw new Error(tr("The live stream has ended."));
    const { error: sendError } = await supabase.from("live_stream_signals").insert({
      stream_id: activeStreamId,
      sender_id: userId,
      recipient_id: recipientId,
      signal_type: signalType,
      payload,
    });
    if (sendError) throw sendError;
  }, [userId]);

  const closePeers = useCallback(() => {
    viewerPeerRef.current?.close();
    viewerPeerRef.current = null;
    for (const peer of hostPeersRef.current.values()) peer.close();
    hostPeersRef.current.clear();
    pendingIceRef.current.clear();
    setConnected(false);
    setRemoteStream(null);
  }, []);

  const clearSession = useCallback(() => {
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    heartbeatRef.current = null;
    closePeers();
    hostMediaRef.current?.getTracks().forEach((track) => track.stop());
    hostMediaRef.current = null;
    setLocalStream(null);
    if (signalChannelRef.current) {
      void supabase.removeChannel(signalChannelRef.current);
      signalChannelRef.current = null;
    }
    streamIdRef.current = null;
    roleRef.current = null;
    hostIdRef.current = null;
    setStreamId(null);
    setRole(null);
  }, [closePeers]);

  const subscribeToSignals = useCallback(async (activeStreamId: string) => {
    const channel = supabase
      .channel(`live-signals-${activeStreamId}-${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "pixel", table: "live_stream_signals", filter: `recipient_id=eq.${userId}` },
        (change) => {
          const signal = change.new as Signal;
          if (signal.stream_id === activeStreamId) {
            void handleSignalRef.current(signal)
              .then(async () => {
                const { error: deleteError } = await supabase
                  .from("live_stream_signals")
                  .delete()
                  .eq("id", signal.id);
                if (deleteError) throw deleteError;
              })
              .catch((cause: unknown) => {
                const message = cause instanceof Error ? cause.message : tr("Could not process live stream signal.");
                setError(message);
                console.error("[live-stream] Signal handling failed", cause);
              });
          }
        },
      );

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error(tr("Timed out connecting to live stream signaling."))), 10000);
      channel.subscribe((status, subscribeError) => {
        if (status === "SUBSCRIBED") {
          window.clearTimeout(timeout);
          signalChannelRef.current = channel;
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          window.clearTimeout(timeout);
          reject(subscribeError ?? new Error(tr("Live stream signaling failed: {status}", { status })));
        }
      });
    }).catch(async (cause: unknown) => {
      await supabase.removeChannel(channel);
      throw cause;
    });
  }, [userId]);

  const createPeer = useCallback((remoteUserId: string, media?: MediaStream) => {
    const peer = new RTCPeerConnection(iceConfiguration());
    media?.getTracks().forEach((track) => peer.addTrack(track, media));
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        void sendSignal(remoteUserId, "ice", { candidate: event.candidate.toJSON() }).catch((cause: unknown) => {
          console.error("[live-stream] Could not send ICE candidate", cause);
        });
      }
    };
    peer.ontrack = (event) => {
      const incoming = event.streams[0] ?? new MediaStream([event.track]);
      setRemoteStream(incoming);
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setConnected(true);
      if (peer.connectionState === "failed" || peer.connectionState === "closed") {
        if (roleRef.current === "viewer") {
          setConnected(false);
          if (peer.connectionState === "failed") void leaveRef.current();
        } else {
          hostPeersRef.current.delete(remoteUserId);
        }
      }
    };
    return peer;
  }, [sendSignal]);

  const addPendingIce = useCallback(async (peerId: string, peer: RTCPeerConnection, candidate: RTCIceCandidateInit) => {
    if (!peer.remoteDescription) {
      pendingIceRef.current.set(peerId, [...(pendingIceRef.current.get(peerId) ?? []), candidate]);
      return;
    }
    await peer.addIceCandidate(new RTCIceCandidate(candidate));
  }, []);

  const flushPendingIce = useCallback(async (peerId: string, peer: RTCPeerConnection) => {
    const candidates = pendingIceRef.current.get(peerId) ?? [];
    pendingIceRef.current.delete(peerId);
    for (const candidate of candidates) {
      await peer.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);

  const handleIncomingSignal = useCallback(async (signal: Signal) => {
    if (signal.recipient_id !== userId || signal.sender_id === userId) return;
    const payload = signal.payload as Record<string, unknown>;

    if (roleRef.current === "host" && signal.signal_type === "join") {
      const { data: membership, error: membershipError } = await supabase
        .from("live_stream_viewers")
        .select("viewer_id")
        .eq("stream_id", signal.stream_id)
        .eq("viewer_id", signal.sender_id)
        .gt("joined_at", new Date(Date.now() - 60000).toISOString())
        .maybeSingle();
      if (membershipError) throw membershipError;
      if (!membership || hostPeersRef.current.has(signal.sender_id) || hostPeersRef.current.size >= 4) return;

      const media = hostMediaRef.current;
      if (!media) throw new Error(tr("The host camera is not available."));
      const peer = createPeer(signal.sender_id, media);
      hostPeersRef.current.set(signal.sender_id, peer);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await sendSignal(signal.sender_id, "offer", { sdp: offer });
      return;
    }

    if (roleRef.current === "host") {
      const peer = hostPeersRef.current.get(signal.sender_id);
      if (!peer) return;
      if (signal.signal_type === "answer" && payload.sdp) {
        await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
        await flushPendingIce(signal.sender_id, peer);
      } else if (signal.signal_type === "ice" && payload.candidate) {
        await addPendingIce(signal.sender_id, peer, payload.candidate as RTCIceCandidateInit);
      }
      return;
    }

    if (roleRef.current !== "viewer") return;
    const peer = viewerPeerRef.current;
    if (!peer) return;
    const hostId = hostIdRef.current;
    if (!hostId || signal.sender_id !== hostId) return;
    if (signal.signal_type === "offer" && payload.sdp) {
      await peer.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
      await flushPendingIce(hostId, peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendSignal(hostId, "answer", { sdp: answer });
    } else if (signal.signal_type === "ice" && payload.candidate) {
      await addPendingIce(hostId, peer, payload.candidate as RTCIceCandidateInit);
    }
  }, [userId, createPeer, sendSignal, addPendingIce, flushPendingIce]);

  handleSignalRef.current = handleIncomingSignal;

  const startBroadcast = useCallback(async (title: string) => {
    setError(null);
    const [media] = await Promise.all([navigator.mediaDevices.getUserMedia({ audio: true, video: true }), prepareIce()]);
    let createdStreamId: string | null = null;
    try {
      const { data: stream, error: createError } = await supabase
        .from("live_streams")
        .insert({ host_id: userId, title: title.trim(), status: "starting", max_viewers: 4 })
        .select("id")
        .single();
      if (createError) throw createError;
      createdStreamId = stream.id;
      streamIdRef.current = stream.id;
      roleRef.current = "host";
      hostMediaRef.current = media;
      setLocalStream(media);
      await subscribeToSignals(stream.id);
      const { error: startError } = await supabase
        .from("live_streams")
        .update({ status: "live", heartbeat_at: new Date().toISOString() })
        .eq("id", stream.id);
      if (startError) throw startError;
      setStreamId(stream.id);
      setRole("host");
      try {
        recorderRef.current = new LiveRecorder(media, stream.id);
        recorderRef.current.start();
      } catch (cause) {
        recorderRef.current = null; // the Live goes on without a replay
        console.error("[live-replay] Could not record", cause);
      }
      heartbeatRef.current = setInterval(() => {
        void supabase.rpc("heartbeat_live_stream", { p_stream_id: stream.id }).then(({ error: heartbeatError }) => {
          if (heartbeatError) {
            setError(heartbeatError.message);
            console.error("[live-stream] Host heartbeat failed", heartbeatError);
            // The database says the stream is over (a moderator ended it): stop filming.
            if (heartbeatError.code === "P0001") void leaveRef.current(false).catch(() => undefined);
          }
        });
      }, 20000);
      return stream.id;
    } catch (cause) {
      media.getTracks().forEach((track) => track.stop());
      if (createdStreamId) {
        const { error: cleanupError } = await supabase.rpc("end_live_stream", { p_stream_id: createdStreamId });
        if (cleanupError) console.error("[live-stream] Could not clean up failed stream startup", cleanupError);
      }
      clearSession();
      throw cause;
    }
  }, [userId, subscribeToSignals, clearSession]);

  const joinBroadcast = useCallback(async (stream: LiveStream) => {
    setError(null);
    await prepareIce();
    const { error: joinError } = await supabase.rpc("join_live_stream", { p_stream_id: stream.id });
    if (joinError) throw joinError;
    streamIdRef.current = stream.id;
    roleRef.current = "viewer";
    hostIdRef.current = stream.host_id;
    try {
      await subscribeToSignals(stream.id);
      const peer = createPeer(stream.host_id);
      viewerPeerRef.current = peer;
      await sendSignal(stream.host_id, "join");
      setStreamId(stream.id);
      setRole("viewer");
      heartbeatRef.current = setInterval(() => {
        void supabase.rpc("join_live_stream", { p_stream_id: stream.id }).then(({ error: heartbeatError }) => {
          if (heartbeatError) {
            setError(heartbeatError.message);
            console.error("[live-stream] Viewer heartbeat failed", heartbeatError);
            void leaveRef.current();
          }
        });
      }, 20000);
    } catch (cause) {
      clearSession();
      const { error: cleanupError } = await supabase.rpc("leave_live_stream", { p_stream_id: stream.id });
      if (cleanupError) console.error("[live-stream] Could not clean up failed stream join", cleanupError);
      throw cause;
    }
  }, [subscribeToSignals, createPeer, sendSignal, clearSession]);

  /** `keep`: offer the host a replay. Not when our team ended the Live. */
  const leaveBroadcast = useCallback(async (keep = true) => {
    const activeStreamId = streamIdRef.current;
    const activeRole = roleRef.current;
    if (!activeStreamId || !activeRole) return;
    let endError: Error | null = null;
    if (activeRole === "host") {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      const film = await recorder?.finish().catch((cause: unknown) => { console.error("[live-replay] Could not finish the recording", cause); return null; });
      if (keep && film) setRecording(film);
      const { error: result } = await supabase.rpc("end_live_stream", { p_stream_id: activeStreamId });
      if (result) endError = result;
    } else {
      const { error: result } = await supabase.rpc("leave_live_stream", { p_stream_id: activeStreamId });
      if (result) endError = result;
    }
    clearSession();
    if (endError) throw endError;
  }, [clearSession]);

  leaveRef.current = leaveBroadcast;

  useEffect(() => () => {
    const activeStreamId = streamIdRef.current;
    const activeRole = roleRef.current;
    if (activeStreamId && activeRole === "host") {
      void supabase.rpc("end_live_stream", { p_stream_id: activeStreamId }).then(({ error: endError }) => {
        if (endError) console.error("[live-stream] Could not end stream on page exit", endError);
      });
    } else if (activeStreamId && activeRole === "viewer") {
      void supabase.rpc("leave_live_stream", { p_stream_id: activeStreamId }).then(({ error: leaveError }) => {
        if (leaveError) console.error("[live-stream] Could not leave stream on page exit", leaveError);
      });
    }
    clearSession();
  }, [clearSession]);

  return {
    streamId,
    role,
    localVideoRef,
    remoteVideoRef,
    connected,
    error,
    recording,
    clearRecording: () => setRecording(null),
    startBroadcast,
    joinBroadcast,
    leaveBroadcast,
  };
}
