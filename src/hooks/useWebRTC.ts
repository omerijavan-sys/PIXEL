import { useState, useRef, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { iceConfiguration, prepareIce } from "@/lib/ice";

/** What the other phone tells us about its side of the call. */
export type RemoteCallState = { muted: boolean; videoOff: boolean; sharing: boolean };
/** How well the call is getting through, from the connection's own numbers. */
export type CallQuality = "good" | "poor" | "bad" | null;

export const canShareScreen = () => typeof navigator !== "undefined" && !!navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function";

interface UseWebRTCOptions {
  userId: string;
  remoteUserId: string;
  callType: "audio" | "video";
  onCallEnded?: () => void;
}

export function useWebRTC({ userId, remoteUserId, callType, onCallEnded }: UseWebRTCOptions) {
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localStream = useRef<MediaStream | null>(null);
  const remoteStream = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);
  const disconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCallerRef = useRef(false);
  const closedRef = useRef(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const durationInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [remote, setRemote] = useState<RemoteCallState>({ muted: false, videoOff: false, sharing: false });
  const [quality, setQuality] = useState<CallQuality>(null);
  const screenTrack = useRef<MediaStreamTrack | null>(null);
  const switching = useRef(false);
  const mine = useRef<RemoteCallState>({ muted: false, videoOff: false, sharing: false });
  const statsInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastStats = useRef<{ lost: number; received: number } | null>(null);

  /** Tells the other phone when our mic, camera or screen sharing changes, so it can show it. */
  const tellState = useCallback((change: Partial<RemoteCallState> = {}) => {
    mine.current = { ...mine.current, ...change };
    channelRef.current?.send({ type: "broadcast", event: "state", payload: { ...mine.current, from: userId } });
  }, [userId]);

  const cleanup = useCallback(() => {
    closedRef.current = true;
    if (durationInterval.current) { clearInterval(durationInterval.current); durationInterval.current = null; }
    if (statsInterval.current) { clearInterval(statsInterval.current); statsInterval.current = null; }
    lastStats.current = null;
    screenTrack.current?.stop();
    screenTrack.current = null;
    if (disconnectTimer.current) { clearTimeout(disconnectTimer.current); disconnectTimer.current = null; }
    pendingCandidates.current = [];
    localStream.current?.getTracks().forEach((t) => t.stop());
    peerConnection.current?.close();
    peerConnection.current = null;
    localStream.current = null;
    remoteStream.current = null;
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    setIsConnected(false);
    setCallDuration(0);
    setIsSharing(false);
    setQuality(null);
  }, []);

  const setupMediaStream = useCallback(async () => {
    const constraints: MediaStreamConstraints = {
      audio: true,
      video: callType === "video" ? { facingMode: "user" } : false,
    };
    const [stream] = await Promise.all([navigator.mediaDevices.getUserMedia(constraints), prepareIce()]);
    if (closedRef.current) {
      // They hung up while the phone was still asking for the microphone.
      stream.getTracks().forEach((track) => track.stop());
      return null;
    }
    localStream.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
    return stream;
  }, [callType]);

  /** Lost packets and round trip time over the last few seconds. */
  const measure = async (pc: RTCPeerConnection) => {
    if (pc.connectionState !== "connected") return;
    try {
      const report = await pc.getStats();
      let lost = 0, received = 0, rtt: number | null = null;
      report.forEach((stat) => {
        if (stat.type === "inbound-rtp") { lost += stat.packetsLost ?? 0; received += stat.packetsReceived ?? 0; }
        if (stat.type === "candidate-pair" && stat.nominated && typeof stat.currentRoundTripTime === "number") rtt = stat.currentRoundTripTime;
      });
      const before = lastStats.current;
      lastStats.current = { lost, received };
      if (!before) return;
      const gotLost = lost - before.lost, got = received - before.received;
      const lossRate = got + gotLost > 0 ? gotLost / (got + gotLost) : 0;
      const roundTrip = rtt ?? 0;
      setQuality(lossRate > 0.12 || roundTrip > 0.8 ? "bad" : lossRate > 0.04 || roundTrip > 0.4 ? "poor" : "good");
    } catch { /* stats aren't essential */ }
  };

  const createPeerConnection = useCallback(
    (stream: MediaStream) => {
      const pc = new RTCPeerConnection(iceConfiguration());
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const remote = new MediaStream();
      remoteStream.current = remote;
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remote;
      }

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remote.addTrack(track);
        });
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && channelRef.current) {
          channelRef.current.send({
            type: "broadcast",
            event: "ice-candidate",
            payload: { candidate: event.candidate.toJSON(), from: userId },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (disconnectTimer.current) { clearTimeout(disconnectTimer.current); disconnectTimer.current = null; }
        if (pc.connectionState === "connected") {
          setIsConnected(true);
          if (!durationInterval.current) durationInterval.current = setInterval(() => setCallDuration((d) => d + 1), 1000);
          if (!statsInterval.current) statsInterval.current = setInterval(() => void measure(pc), 3000);
          tellState();
        }
        if (pc.connectionState === "disconnected") {
          // Brief network blips recover on their own; only hang up if it stays down.
          disconnectTimer.current = setTimeout(() => { cleanup(); onCallEnded?.(); }, 8000);
        }
        if (["failed", "closed"].includes(pc.connectionState)) {
          cleanup();
          onCallEnded?.();
        }
      };

      peerConnection.current = pc;
      return pc;
    },
    [userId, cleanup, onCallEnded, tellState]
  );

  const flushCandidates = async (pc: RTCPeerConnection) => {
    const queued = pendingCandidates.current.splice(0);
    for (const c of queued) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) { console.error("Error adding ICE candidate:", e); } }
  };

  const setupSignaling = useCallback((onSubscribed?: () => void) => {
    const roomId = [userId, remoteUserId].sort().join("-");
    const channel = supabase.channel(`call-${roomId}`);

    channel
      .on("broadcast", { event: "offer" }, async ({ payload }) => {
        if (payload.from === userId) return;
        const pc = peerConnection.current;
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        channel.send({
          type: "broadcast",
          event: "answer",
          payload: { sdp: answer, from: userId },
        });
      })
      .on("broadcast", { event: "answer" }, async ({ payload }) => {
        if (payload.from === userId) return;
        const pc = peerConnection.current;
        if (!pc) return;
        if (pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushCandidates(pc);
      })
      .on("broadcast", { event: "ready" }, async ({ payload }) => {
        // The other person just picked up and joined the channel: send the offer again, with fresh ICE candidates.
        if (payload.from === userId || !isCallerRef.current) return;
        const pc = peerConnection.current;
        if (!pc || pc.connectionState === "connected") return;
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        channel.send({ type: "broadcast", event: "offer", payload: { sdp: offer, from: userId } });
      })
      .on("broadcast", { event: "ice-candidate" }, async ({ payload }) => {
        if (payload.from === userId) return;
        const pc = peerConnection.current;
        if (!pc) return;
        if (!pc.remoteDescription) { pendingCandidates.current.push(payload.candidate); return; }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch (e) {
          console.error("Error adding ICE candidate:", e);
        }
      })
      .on("broadcast", { event: "state" }, ({ payload }) => {
        if (payload.from === userId) return;
        setRemote({ muted: !!payload.muted, videoOff: !!payload.videoOff, sharing: !!payload.sharing });
      })
      .on("broadcast", { event: "hangup" }, ({ payload }) => {
        if (payload.from === userId) return;
        cleanup();
        onCallEnded?.();
      })
      .subscribe((status) => { if (status === "SUBSCRIBED") onSubscribed?.(); });

    channelRef.current = channel;
    return channel;
  }, [userId, remoteUserId, cleanup, onCallEnded]);

  const startCall = useCallback(async () => {
    isCallerRef.current = true;
    closedRef.current = false;
    const stream = await setupMediaStream();
    if (!stream) return;
    const channel = setupSignaling();
    const pc = createPeerConnection(stream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    channel.send({
      type: "broadcast",
      event: "offer",
      payload: { sdp: offer, from: userId },
    });
  }, [setupMediaStream, setupSignaling, createPeerConnection, userId]);

  const answerCall = useCallback(async () => {
    isCallerRef.current = false;
    closedRef.current = false;
    const stream = await setupMediaStream();
    if (!stream) return;
    createPeerConnection(stream);
    // Tell the caller we are listening, so it (re)sends the offer we may have missed while the phone rang.
    setupSignaling(() => {
      channelRef.current?.send({ type: "broadcast", event: "ready", payload: { from: userId } });
    });
  }, [setupMediaStream, setupSignaling, createPeerConnection, userId]);

  const hangup = useCallback(() => {
    channelRef.current?.send({
      type: "broadcast",
      event: "hangup",
      payload: { from: userId },
    });
    cleanup();
    onCallEnded?.();
  }, [userId, cleanup, onCallEnded]);

  const toggleMute = useCallback(() => {
    const audioTrack = localStream.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsMuted(!audioTrack.enabled);
      tellState({ muted: !audioTrack.enabled });
    }
  }, [tellState]);

  const toggleVideo = useCallback(() => {
    const videoTrack = localStream.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsVideoOff(!videoTrack.enabled);
      tellState({ videoOff: !videoTrack.enabled });
    }
  }, [tellState]);

  const videoSender = () => peerConnection.current?.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === "video")?.sender ?? null;

  const showLocal = (stream: MediaStream) => { if (localVideoRef.current) localVideoRef.current.srcObject = stream; };

  /** Back to the camera after sharing the screen. */
  const stopSharing = useCallback(async () => {
    const track = screenTrack.current;
    if (!track) return;
    screenTrack.current = null;
    track.onended = null;
    track.stop();
    const camera = localStream.current?.getVideoTracks()[0] ?? null;
    await videoSender()?.replaceTrack(camera).catch((cause) => console.error("[calls] Could not go back to the camera", cause));
    if (localStream.current) showLocal(localStream.current);
    setIsSharing(false);
    tellState({ sharing: false });
  }, [tellState]);

  /** Shows the screen, a window or a tab in place of the camera. Throws when it isn't allowed. */
  const shareScreen = useCallback(async () => {
    if (screenTrack.current || !canShareScreen()) return;
    const sender = videoSender();
    if (!sender) return;
    const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false });
    const [track] = display.getVideoTracks();
    if (!track) return;
    if (closedRef.current) { track.stop(); return; }
    if ("contentHint" in track) track.contentHint = "detail";
    screenTrack.current = track;
    // Stopped from the browser's own "Stop sharing" bar.
    track.onended = () => void stopSharing();
    await sender.replaceTrack(track);
    showLocal(new MediaStream([track]));
    setIsSharing(true);
    tellState({ sharing: true });
  }, [stopSharing, tellState]);

  /** Front or back camera, on phones that have both. */
  const flipCamera = useCallback(async () => {
    const stream = localStream.current;
    const old = stream?.getVideoTracks()[0];
    if (!stream || !old || switching.current) return;
    switching.current = true;
    const next = facing === "user" ? "environment" : "user";
    try {
      // Phones open one camera at a time, so the old one closes first.
      old.stop();
      let track: MediaStreamTrack;
      try {
        [track] = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: next } } })).getVideoTracks();
      } catch {
        [track] = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } })).getVideoTracks();
        stream.removeTrack(old);
        stream.addTrack(track);
        track.enabled = !isVideoOff;
        if (!screenTrack.current) { await videoSender()?.replaceTrack(track); showLocal(stream); }
        throw new Error("No other camera");
      }
      if (closedRef.current) { track.stop(); return; }
      track.enabled = !isVideoOff;
      stream.removeTrack(old);
      stream.addTrack(track);
      if (!screenTrack.current) { await videoSender()?.replaceTrack(track); showLocal(stream); }
      setFacing(next);
    } finally {
      switching.current = false;
    }
  }, [facing, isVideoOff]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  return {
    localVideoRef,
    remoteVideoRef,
    isConnected,
    isMuted,
    isVideoOff,
    callDuration,
    startCall,
    answerCall,
    hangup,
    toggleMute,
    toggleVideo,
    isSharing,
    shareScreen,
    stopSharing,
    facing,
    flipCamera,
    remote,
    quality,
  };
}
