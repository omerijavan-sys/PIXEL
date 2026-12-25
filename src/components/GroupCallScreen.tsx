import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, Mic, MicOff, MonitorOff, MonitorUp, Phone, PhoneOff, SwitchCamera, Users, Video, VideoOff } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { CallPerson, CallView } from "@/lib/group-call-engine";
import { formatDuration, type CallType } from "@/lib/group-calls";
import { tr } from "@/lib/i18n";

const useMedia = <T extends HTMLMediaElement>(stream: MediaStream | null | undefined) => {
  const ref = useRef<T>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== (stream ?? null)) ref.current.srcObject = stream ?? null; }, [stream]);
  return ref;
};

/** Everyone's sound. Kept apart from the pictures, so it goes on while the call is small. */
const Voice = ({ stream }: { stream: MediaStream }) => {
  const ref = useMedia<HTMLAudioElement>(stream);
  return <audio ref={ref} autoPlay />;
};

/** A wide picture (most often a shared screen) is shown whole, not cropped to the tile. */
const Picture = ({ stream, mirrored }: { stream: MediaStream; mirrored?: boolean }) => {
  const ref = useMedia<HTMLVideoElement>(stream);
  const [wide, setWide] = useState(false);
  const measure = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth, videoHeight } = event.currentTarget;
    setWide(!!videoWidth && !!videoHeight && videoWidth / videoHeight > 1.5);
  };
  return <video ref={ref} autoPlay playsInline muted onLoadedMetadata={measure} onResize={measure}
    className={`absolute inset-0 h-full w-full bg-black ${wide ? "object-contain" : "object-cover"} ${mirrored ? "-scale-x-100" : ""}`} />;
};

const Tile = ({ person, you, stream, camera, muted, speaking, connected, mirrored }: {
  person: Pick<CallPerson, "username" | "full_name" | "avatar_url">; you?: boolean; stream?: MediaStream | null;
  camera: boolean; muted: boolean; speaking: boolean; connected: boolean; mirrored?: boolean;
}) => {
  const name = you ? tr("You") : person.full_name || person.username;
  return (
    <div role="group" aria-label={muted ? (connected ? tr("{name}, muted", { name }) : tr("{name}, muted, connecting", { name })) : (connected ? name : tr("{name}, connecting", { name }))}
      className={`relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-3xl bg-white/[0.05] ring-1 transition-shadow duration-200 ${speaking ? "shadow-[0_0_28px_-6px_rgba(232,121,249,0.8)] ring-2 ring-fuchsia-400" : "ring-white/10"}`}>
      {camera && stream && connected
        ? <Picture stream={stream} mirrored={mirrored} />
        : <Avatar className={`aspect-square h-[45%] max-h-28 min-h-12 w-auto ring-2 ring-white/10 ${connected ? "" : "animate-pulse opacity-50"}`}>
            <AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" />
            <AvatarFallback className="bg-gradient-to-br from-fuchsia-500/50 to-violet-700/50 text-2xl font-semibold text-white">{person.username[0]?.toUpperCase()}</AvatarFallback>
          </Avatar>}
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white">
        {!connected ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : muted && <MicOff className="h-3 w-3 shrink-0 text-rose-400" />}
        <span className="truncate">{name}</span>
      </span>
    </div>
  );
};

const Control = ({ label, off, onClick, children }: { label: string; off?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick}
    className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors ${off ? "bg-white text-black hover:bg-white/90" : "bg-white/10 text-white hover:bg-white/20"}`}>{children}</button>
);

const Clock = ({ since }: { since: number }) => {
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(timer); }, []);
  return <span className="tabular-nums">{formatDuration(Math.max(0, Math.floor((Date.now() - since) / 1000)))}</span>;
};

/** Rows and columns that give every tile a fair share of the screen. */
const gridFor = (tiles: number) => tiles === 1 ? "grid-cols-1" : tiles === 2 ? "grid-cols-1 sm:grid-cols-2" : tiles <= 4 ? "grid-cols-2" : tiles <= 6 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4";

const canShareScreen = () => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

export const GroupCallScreen = ({ name, type, view, userId, small, mirrored, onSmall, onMute, onCamera, onFlip, onShare, onLeave }: {
  name: string; type: CallType; view: CallView | null; userId: string; small: boolean; mirrored: boolean;
  onSmall: (small: boolean) => void; onMute: () => void; onCamera: () => void; onFlip: () => void; onShare: () => void; onLeave: () => void;
}) => {
  const [cameras, setCameras] = useState(1);
  const hasPicture = !!view?.camera;
  useEffect(() => {
    if (!hasPicture) return;
    void navigator.mediaDevices.enumerateDevices().then((devices) => setCameras(devices.filter((device) => device.kind === "videoinput").length)).catch(() => undefined);
  }, [hasPicture]);

  const joined = !!view?.joinedAt;
  const me = view?.people.find((person) => person.id === userId);
  const others = view?.people.filter((person) => person.id !== userId) ?? [];
  const voices = Object.entries(view?.media ?? {}).map(([session, stream]) => <Voice key={session} stream={stream} />);

  if (small) {
    return (
      <>
        {voices}
        <div className="fixed right-3 top-[calc(8.5rem+env(safe-area-inset-top))] z-[90] flex items-center gap-1 rounded-full border border-fuchsia-300/30 bg-black/85 p-1 text-white shadow-lg shadow-fuchsia-500/20 backdrop-blur">
          <button type="button" aria-label={tr("Back to the call in {name}", { name })} onClick={() => onSmall(false)} className="flex items-center gap-2 rounded-full py-1.5 pl-3 pr-2 text-sm font-medium hover:bg-white/10">
            {type === "video" ? <Video className="h-4 w-4 text-fuchsia-300" /> : <Phone className="h-4 w-4 text-fuchsia-300" />}
            <span className="max-w-28 truncate">{name}</span>
            {view?.joinedAt && <span className="text-xs text-white/70"><Clock since={view.joinedAt} /></span>}
          </button>
          <button type="button" aria-label={tr("Leave call")} onClick={onLeave} className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-600 hover:bg-rose-500"><PhoneOff className="h-4 w-4" /></button>
        </div>
      </>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={tr("Call in {name}", { name })}
      className="fixed inset-0 z-[90] flex flex-col bg-[#07060b] bg-[radial-gradient(90%_55%_at_50%_0%,rgba(168,85,247,0.22),transparent)] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-white">
      {voices}
      <header className="flex shrink-0 items-center gap-3 p-3">
        <button type="button" aria-label={tr("Make the call small")} title={tr("Make the call small")} onClick={() => onSmall(true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><ChevronDown className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1 text-center">
          <h2 className="truncate font-semibold">{name}</h2>
          <p className="text-xs text-white/60">{type === "video" ? tr("Video call") : tr("Voice call")}{view?.joinedAt && <> · <Clock since={view.joinedAt} /></>}</p>
        </div>
        <span className="flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-full bg-white/10 px-2.5 text-sm" aria-label={tr("{count} in the call", { count: others.length + 1 })}><Users className="h-4 w-4" />{others.length + 1}</span>
      </header>

      <div className={`mx-auto grid min-h-0 w-full max-w-5xl flex-1 auto-rows-fr gap-2 px-3 ${gridFor(others.length + 1)} ${others.length > 1 && others.length % 2 === 0 ? "max-sm:[&>:last-child]:col-span-2" : ""} ${others.length === 2 ? "sm:grid-cols-3" : ""}`}>
        <Tile person={me ?? { username: tr("You"), full_name: null, avatar_url: null }} you stream={view?.local} camera={!!view?.camera || !!view?.sharing} muted={!!view?.muted} speaking={false} connected={joined} mirrored={mirrored && !view?.sharing} />
        {others.map((person) => (
          <Tile key={person.session} person={person} stream={view?.media[person.session]} camera={person.camera && type === "video"} muted={person.muted}
            speaking={!person.muted && !!view?.speaking.includes(person.session)} connected={!!view?.connected.includes(person.session)} />
        ))}
      </div>
      <p role="status" className="min-h-9 shrink-0 px-6 pt-3 text-center text-sm text-white/60">
        {!joined ? tr("Joining...") : others.length === 0 ? tr("Waiting for others. Anyone in the group can join.") : view?.sharing ? tr("You're sharing your screen") : ""}
      </p>

      <div className="flex shrink-0 items-center justify-center gap-4 px-4 pb-6 pt-2">
        <Control label={view?.muted ? tr("Unmute") : tr("Mute")} off={view?.muted} onClick={onMute}>{view?.muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}</Control>
        {type === "video" && <Control label={view?.camera ? tr("Turn camera off") : tr("Turn camera on")} off={joined && !view?.camera} onClick={onCamera}>{view?.camera ? <Video className="h-6 w-6" /> : <VideoOff className="h-6 w-6" />}</Control>}
        {type === "video" && view?.camera && !view?.sharing && cameras > 1 && <Control label={tr("Switch camera")} onClick={onFlip}><SwitchCamera className="h-6 w-6" /></Control>}
        {type === "video" && joined && canShareScreen() && <Control label={view?.sharing ? tr("Stop sharing") : tr("Share screen")} off={view?.sharing} onClick={onShare}>{view?.sharing ? <MonitorOff className="h-6 w-6" /> : <MonitorUp className="h-6 w-6" />}</Control>}
        <button type="button" aria-label={tr("Leave call")} title={tr("Leave call")} onClick={onLeave} className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-500"><PhoneOff className="h-6 w-6" /></button>
      </div>
    </div>
  );
};
