import { useEffect, useRef, useState } from "react";
import { Maximize2, Mic, MicOff, Minimize2, MonitorOff, MonitorUp, PhoneOff, PictureInPicture2, SignalLow, SwitchCamera, Video, VideoOff as VideoOffIcon } from "lucide-react";
import { toast as sonnerToast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { canShareScreen, useWebRTC } from "@/hooks/useWebRTC";
import { tr } from "@/lib/i18n";

const toast = ({ title, description, variant }: { title: string; description?: string; variant?: "destructive" }) => {
  if (variant === "destructive") sonnerToast.error(title, { description });
  else sonnerToast(title, { description });
};

type CallProfile = { username: string; avatar_url: string | null; full_name: string | null };

const formatDuration = (seconds: number) => {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
};

const CallButton = ({ label, off, onClick, children }: { label: string; off?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} aria-pressed={off} onClick={(event) => { event.stopPropagation(); onClick(); }}
    className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition-colors ${off ? "bg-white text-black hover:bg-white/90" : "bg-white/15 text-white backdrop-blur hover:bg-white/25"}`}>{children}</button>
);

/** A one-to-one call, over the whole screen. */
export const CallOverlay = ({
  user, remoteUserId, callType, selectedProfile, isCaller, onEnd, onConnected,
}: {
  user: { id: string }; remoteUserId: string; callType: "audio" | "video";
  selectedProfile: CallProfile | undefined; isCaller: boolean; onEnd: () => void; onConnected: () => void;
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
          <audio ref={localVideoRef as unknown as React.RefObject<HTMLAudioElement>} autoPlay muted className="hidden" />
          <audio ref={remoteVideoRef as unknown as React.RefObject<HTMLAudioElement>} autoPlay className="hidden" />
        </>
      )}
    </div>
  );
};

