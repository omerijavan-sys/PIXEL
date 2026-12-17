import { useState, useRef, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

// WebRTC ICE configuration — uses Cloudflare STUN + OpenRelay TURN (UDP/TCP/TLS)
// so calls connect reliably across symmetric NATs, mobile carriers, and firewalls.
export const WEBRTC_ICE_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.l.google.com:19302" },
    {
      urls: [
        "turn:openrelay.metered.ca:80",
        "turn:openrelay.metered.ca:443",
        "turn:openrelay.metered.ca:80?transport=tcp",
        "turns:openrelay.metered.ca:443?transport=tcp",
      ],
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
  iceCandidatePoolSize: 10,
  bundlePolicy: "max-bundle",
  rtcpMuxPolicy: "require",
};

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
  const [isConnected, setIsConnected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const durationInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const cleanup = useCallback(() => {
    if (durationInterval.current) { clearInterval(durationInterval.current); durationInterval.current = null; }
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
  }, []);

  const setupMediaStream = useCallback(async () => {
    const constraints: MediaStreamConstraints = {
      audio: true,
      video: callType === "video",
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    localStream.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
    return stream;
  }, [callType]);

  const createPeerConnection = useCallback(
    (stream: MediaStream) => {
      const pc = new RTCPeerConnection(WEBRTC_ICE_CONFIGURATION);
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
    [userId, cleanup, onCallEnded]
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
    const stream = await setupMediaStream();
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
    const stream = await setupMediaStream();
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
    }
  }, []);

  const toggleVideo = useCallback(() => {
    const videoTrack = localStream.current?.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsVideoOff(!videoTrack.enabled);
    }
  }, []);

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
  };
}
