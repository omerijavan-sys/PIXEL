import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { GroupCallScreen } from "@/components/GroupCallScreen";
import { errMessage } from "@/lib/db";
import { GroupCallEngine, wasRefused, type CallView } from "@/lib/group-call-engine";
import type { CallType } from "@/lib/group-calls";
import { tr } from "@/lib/i18n";

type Target = { groupId: string; name: string; type: CallType };
type GroupCallState = {
  /** The group whose call this phone is in, or joining. */
  groupId: string | null;
  /** Joins the group's call; with `start`, starts one if there is none. */
  join: (target: Target, start?: boolean) => void;
  leave: () => void;
};

const GroupCallContext = createContext<GroupCallState>({ groupId: null, join: () => undefined, leave: () => undefined });
export const useGroupCall = () => useContext(GroupCallContext);

/** Holds the group call above the pages, so it goes on while you read messages or look around. */
export const GroupCallProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const engine = useRef<GroupCallEngine | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [view, setView] = useState<CallView | null>(null);
  const [small, setSmall] = useState(false);

  const clear = useCallback(() => {
    engine.current = null;
    setTarget(null);
    setView(null);
    setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["group-calls"] }), 500);
  }, [queryClient]);

  const leave = useCallback(() => {
    if (!engine.current) return;
    engine.current.close();
    clear();
  }, [clear]);

  const targetRef = useRef(target);
  targetRef.current = target;
  const join = useCallback((next: Target, start = false) => {
    setSmall(false);
    if (engine.current && targetRef.current?.groupId === next.groupId) return;
    engine.current?.close();
    const call: GroupCallEngine = new GroupCallEngine(next.groupId, next.type,
      (update) => { if (engine.current === call) setView(update); },
      (message) => { if (engine.current !== call) return; clear(); if (message) toast.info(message); });
    engine.current = call;
    setTarget(next);
    setView(null);
    call.join(start).catch((error: unknown) => {
      if (engine.current !== call) return;
      console.error("[group-calls] Could not join", error);
      clear();
      if (wasRefused(error)) toast.error(tr("Allow the microphone to join the call"), { description: tr("You can change this in your browser or phone settings.") });
      else if (error instanceof DOMException) toast.error(tr("The call couldn't start"), { description: tr("Check your microphone, then try again.") });
      else toast.error(errMessage(error, tr("Couldn't join the call. Try again.")));
    });
  }, [clear]);

  // Signing out, or into another account, hangs up.
  const userId = user?.id;
  useEffect(() => () => { engine.current?.close(); if (engine.current) clear(); }, [userId, clear]);

  // The phone's back button leaves the call running in a corner instead of hiding the page behind it.
  const active = !!target;
  useEffect(() => {
    if (!active) return;
    const shrink = () => setSmall(true);
    window.addEventListener("popstate", shrink);
    return () => window.removeEventListener("popstate", shrink);
  }, [active]);

  // A sleeping screen can cut the call off.
  useEffect(() => {
    if (!active) return;
    let lock: { release: () => Promise<void> } | null = null, over = false;
    const keepAwake = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock?.request("screen");
        if (over) void next?.release(); else lock = next ?? null;
      } catch (error) { console.warn("[group-calls] The screen may turn off", error); }
    };
    void keepAwake();
    document.addEventListener("visibilitychange", keepAwake);
    return () => { over = true; document.removeEventListener("visibilitychange", keepAwake); void lock?.release(); };
  }, [active]);

  const groupId = target?.groupId ?? null;
  const state = useMemo(() => ({ groupId, join, leave }), [groupId, join, leave]);

  const share = () => {
    const call = engine.current;
    if (!call) return;
    (view?.sharing ? call.stopSharing() : call.shareScreen()).catch((error: unknown) => {
      if (wasRefused(error)) return; // they chose not to share
      console.error("[group-calls] Screen", error);
      toast.error(tr("Couldn't share your screen"));
    });
  };

  const cameraStep = (step: "toggleCamera" | "flipCamera") => {
    engine.current?.[step]().catch((error: unknown) => {
      console.error("[group-calls] Camera", error);
      toast.error(wasRefused(error) ? tr("Allow the camera to show yourself") : tr("The camera couldn't be opened"));
    });
  };

  return (
    <GroupCallContext.Provider value={state}>
      {children}
      {target && userId && (
        <GroupCallScreen name={target.name} type={view?.type ?? target.type} view={view} userId={userId} small={small} mirrored={engine.current?.mirrored ?? true}
          onSmall={setSmall} onMute={() => engine.current?.toggleMute()} onCamera={() => cameraStep("toggleCamera")} onFlip={() => cameraStep("flipCamera")} onShare={share} onLeave={leave} />
      )}
    </GroupCallContext.Provider>
  );
};
