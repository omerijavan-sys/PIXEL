import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { makesOffer, videoLimits, type CallType } from "@/lib/group-calls";
import { iceConfiguration, prepareIce } from "@/lib/ice";
import { IS_LITE } from "@/lib/lite";
import { tr } from "@/lib/i18n";

export type CallPerson = { id: string; username: string; full_name: string | null; avatar_url: string | null; session: string; muted: boolean; camera: boolean };
/** What the screen shows. `media` and `connected` are by session: one visit of one person to the call. */
export type CallView = {
  type: CallType;
  people: CallPerson[];
  media: Record<string, MediaStream>;
  connected: string[];
  speaking: string[];
  local: MediaStream | null;
  muted: boolean;
  camera: boolean;
  /** Our screen goes out in place of the camera. */
  sharing: boolean;
  joinedAt: number | null;
};
type Signal = { id: number; from_session: string; payload: SignalPayload };
type SignalPayload =
  | { type: "offer" | "answer"; n: number; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; candidates: RTCIceCandidateInit[] };
type Peer = {
  session: string; pc: RTCPeerConnection; stream: MediaStream; offers: boolean;
  /** Number of the latest offer: an answer to an older one is ignored. */
  n: number; offeredAt: number;
  early: RTCIceCandidateInit[]; outbox: RTCIceCandidateInit[]; outboxTimer?: ReturnType<typeof setTimeout>;
};

const TICK = 2500;
const CHECK_IN_EVERY = 4; // ticks
const RETRY_AFTER = 12_000;
const ALONE_FOR = 3 * 60_000;
export const wasRefused = (cause: unknown) => cause instanceof DOMException && cause.name === "NotAllowedError";

/**
 * This phone's side of a group call: a direct connection to each other person's phone.
 * The database says who is in the call and carries the messages that set the connections up.
 */
export class GroupCallEngine {
  private session = crypto.randomUUID();
  private callId: string | null = null;
  private closed = false;
  private peers = new Map<string, Peer>();
  private channel: ReturnType<typeof supabase.channel> | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private seen = new Set<number>();
  private work: Promise<void> = Promise.resolve();
  private lastCheckIn: Promise<void> = Promise.resolve();
  private nextCheckIn: Promise<void> | null = null;
  private local = new MediaStream();
  private facing: "user" | "environment" = "user";
  private switchingCamera = false;
  private aloneSince = Date.now();
  private token = "";
  private view: CallView;

  constructor(
    private groupId: string,
    type: CallType,
    private onChange: (view: CallView) => void,
    /** The call is over for this phone, other than by hanging up. */
    private onEnd: (message: string) => void,
  ) {
    this.view = { type, people: [], media: {}, connected: [], speaking: [], local: null, muted: false, camera: type === "video", sharing: false, joinedAt: null };
  }

  private update(change: Partial<CallView>) {
    if (this.closed) return;
    this.view = { ...this.view, ...change };
    this.onChange(this.view);
  }

  private videoConstraints(): MediaTrackConstraints {
    const [width, height, frameRate] = IS_LITE ? [320, 240, 12] : [640, 480, 24];
    return { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: frameRate }, facingMode: this.facing };
  }

  private async openMedia() {
    const wantsVideo = this.view.type === "video";
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: wantsVideo && this.videoConstraints() });
    } catch (cause) {
      if (!wantsVideo) throw cause;
      // No camera, or it wasn't allowed: join with sound only.
      console.error("[group-calls] No camera", cause);
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }

  /** Joins the call, or starts one when `start` is set. Throws when it can't. */
  async join(start: boolean) {
    try {
      const [media] = await Promise.all([this.openMedia(), prepareIce()]);
      this.local = media;
      if (this.closed) return this.stopMedia();
      this.update({ local: media, camera: media.getVideoTracks().length > 0 });
      await this.listen();
      if (this.closed) return;
      const { data, error } = await db.rpc("join_group_call", { _group: this.groupId, _session: this.session, _type: start ? this.view.type : null });
      if (error) throw error;
      const call = data as { id: string; call_type: CallType };
      this.callId = call.id;
      // Hung up while it was still joining.
      if (this.closed) return void this.tellLeft();
      if (call.call_type !== this.view.type) {
        // Someone else started a call of the other kind at the same moment.
        this.dropCamera();
        this.update({ type: call.call_type, camera: false });
      }
      this.aloneSince = Date.now();
      this.update({ joinedAt: Date.now() });
      let ticks = 0;
      this.timers.push(setInterval(() => void this.tick(++ticks), TICK), setInterval(() => this.listenForVoices(), 400));
      window.addEventListener("pagehide", this.onPageHide);
      await this.checkIn();
    } catch (cause) {
      this.close();
      throw cause;
    }
  }

  private listen() {
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(tr("Could not reach PIXEL. Check your connection and try again."))), 10_000);
      this.channel = supabase.channel(`group-call-${this.session}`)
        .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "group_call_signals", filter: `to_session=eq.${this.session}` }, ({ new: signal }) => this.receive([signal as Signal]))
        .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "group_calls", filter: `group_id=eq.${this.groupId}` }, () => void this.checkIn())
        .subscribe((state) => {
          if (state === "SUBSCRIBED") {
            clearTimeout(timeout);
            resolve();
            // After a reconnect: whatever came in the meantime.
            if (this.callId) { void this.checkIn(); void this.fetchSignals(); }
          }
        });
    });
  }

  private async tick(ticks: number) {
    if (this.closed) return;
    if (ticks % CHECK_IN_EVERY === 0) void this.checkIn();
    if (this.peers.size) this.aloneSince = Date.now();
    else if (Date.now() - this.aloneSince > ALONE_FOR) return this.finish(tr("Nobody else is in the call, so it ended."));
    const waiting = [...this.peers.values()].filter((peer) => peer.pc.connectionState !== "connected");
    if (!waiting.length) return;
    // Live updates can miss one, so look as well while someone is still connecting.
    void this.fetchSignals();
    for (const peer of waiting) if (peer.offers && Date.now() - peer.offeredAt > RETRY_AFTER) this.queue(() => this.offer(peer, true));
  }

  /** Tells the database this phone is still here, and learns who else is. One at a time, so an old answer never undoes a newer one. */
  private checkIn() {
    this.nextCheckIn ??= this.lastCheckIn.then(() => {
      this.nextCheckIn = null;
      this.lastCheckIn = this.checkInNow().catch((cause) => console.error("[group-calls] Could not check in", cause));
      return this.lastCheckIn;
    });
    return this.nextCheckIn;
  }

  private async checkInNow() {
    if (this.closed || !this.callId) return;
    void supabase.auth.getSession().then(({ data }) => { this.token = data.session?.access_token ?? ""; });
    const { data, error } = await db.rpc("group_call_check_in", { _call: this.callId, _session: this.session, _muted: this.view.muted, _camera: this.view.camera || this.view.sharing });
    if (this.closed) return;
    if (error) return console.error("[group-calls] Could not check in", error);
    if (!data) return this.finish(tr("You're no longer in this call."));
    const people = data as CallPerson[];
    const here = new Set(people.map((person) => person.session));
    for (const peer of this.peers.values()) if (!here.has(peer.session)) this.drop(peer);
    for (const person of people) {
      if (person.session === this.session || this.peers.has(person.session)) continue;
      const peer = this.connect(person.session);
      if (peer.offers) this.queue(() => this.offer(peer, false));
    }
    this.update({ people });
    this.limitVideo();
  }

  private connect(session: string) {
    const pc = new RTCPeerConnection({ ...iceConfiguration(), iceCandidatePoolSize: 0 });
    const peer: Peer = { session, pc, stream: new MediaStream(), offers: makesOffer(this.session, session), n: 0, offeredAt: Date.now(), early: [], outbox: [] };
    this.peers.set(session, peer);
    if (peer.offers) {
      pc.addTransceiver("audio", { direction: "sendrecv" });
      if (this.view.type === "video") pc.addTransceiver("video", { direction: "sendrecv" });
      this.giveTracks(peer);
    }
    pc.ontrack = ({ track }) => {
      peer.stream.addTrack(track);
      this.update({ media: { ...this.view.media, [session]: peer.stream } });
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      peer.outbox.push(candidate.toJSON());
      // Sent a few at a time: each one is a row in the database.
      peer.outboxTimer ??= setTimeout(() => {
        peer.outboxTimer = undefined;
        void this.send(session, { type: "ice", candidates: peer.outbox.splice(0) });
      }, 250);
    };
    pc.onconnectionstatechange = () => {
      this.update({ connected: [...this.peers.values()].filter((other) => other.pc.connectionState === "connected").map((other) => other.session) });
      if (pc.connectionState === "connected") this.limitVideo();
    };
    return peer;
  }

  private drop(peer: Peer) {
    clearTimeout(peer.outboxTimer);
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    this.peers.delete(peer.session);
    const { [peer.session]: _gone, ...media } = this.view.media;
    this.update({ media, connected: this.view.connected.filter((session) => session !== peer.session), speaking: this.view.speaking.filter((session) => session !== peer.session) });
  }

  private screen: MediaStreamTrack | null = null;
  private track = (kind: string) => (kind === "video" && this.screen) || (this.local.getTracks().find((track) => track.kind === kind) ?? null);

  /** Sends the picture we show now (the screen while sharing, else the camera) on every connection. */
  private sendPicture() {
    return Promise.all([...this.peers.values()].flatMap(({ pc }) => pc.getTransceivers())
      .map(({ sender, receiver }) => receiver.track.kind === "video" && sender.replaceTrack(this.track("video"))))
      .catch((cause) => console.error("[group-calls] Could not switch the picture", cause));
  }

  /** Shows the screen, a window or a tab in place of the camera, in video calls. Throws when it isn't allowed. */
  async shareScreen() {
    if (this.screen || this.view.type !== "video" || typeof navigator.mediaDevices?.getDisplayMedia !== "function") return;
    const [track] = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false })).getVideoTracks();
    if (!track) return;
    if (this.closed) return void track.stop();
    if ("contentHint" in track) track.contentHint = "detail";
    this.screen = track;
    // Stopped from the browser's own "Stop sharing" bar.
    track.onended = () => void this.stopSharing();
    await this.sendPicture();
    this.update({ sharing: true, local: new MediaStream([...this.local.getAudioTracks(), track]) });
    void this.checkIn();
  }

  async stopSharing() {
    const track = this.screen;
    if (!track) return;
    this.screen = null;
    track.onended = null;
    track.stop();
    await this.sendPicture();
    this.update({ sharing: false, local: new MediaStream(this.local.getTracks()) });
    void this.checkIn();
  }

  /** Sends our sound and picture on this connection. */
  private giveTracks(peer: Peer) {
    return Promise.all(peer.pc.getTransceivers().map((transceiver) => {
      transceiver.direction = "sendrecv";
      return transceiver.sender.replaceTrack(this.track(transceiver.receiver.track.kind));
    }));
  }

  /** Connection steps run one after another, in the order they came. */
  private queue(step: () => Promise<unknown>) {
    this.work = this.work.then(async () => {
      if (this.closed) return;
      try { await step(); } catch (cause) { if (!this.closed) console.error("[group-calls] Connection step failed", cause); }
    });
  }

  private async offer(peer: Peer, restart: boolean) {
    if (this.peers.get(peer.session) !== peer) return;
    peer.offeredAt = Date.now();
    const n = ++peer.n;
    const sdp = await peer.pc.createOffer({ iceRestart: restart });
    await peer.pc.setLocalDescription(sdp);
    await this.send(peer.session, { type: "offer", n, sdp });
  }

  private async send(to: string, payload: SignalPayload) {
    if (this.closed || !this.callId) return;
    const { error } = await db.rpc("send_call_signal", { _call: this.callId, _session: this.session, _to: to, _payload: payload });
    if (error) console.error("[group-calls] Could not send", payload.type, error);
  }

  private async fetchSignals() {
    const { data, error } = await db.from("group_call_signals").select("id, from_session, payload").eq("to_session", this.session).order("id");
    if (error) return console.error("[group-calls] Could not look for signals", error);
    this.receive(data as Signal[]);
  }

  private receive(signals: Signal[]) {
    for (const signal of signals) {
      if (this.seen.has(signal.id)) continue;
      this.seen.add(signal.id);
      this.queue(() => this.handle(signal));
    }
  }

  private async handle({ from_session: from, payload }: Signal) {
    // They can reach us before we have heard that they joined.
    if (!this.peers.has(from)) await this.checkIn();
    const peer = this.peers.get(from);
    if (!peer) return;
    const { pc } = peer;
    if (payload.type === "ice") {
      if (!pc.remoteDescription) { peer.early.push(...payload.candidates); return; }
      return this.addCandidates(pc, payload.candidates);
    }
    if (payload.type === "offer") {
      if (peer.offers || payload.n <= peer.n) return;
      peer.n = payload.n;
      await pc.setRemoteDescription(payload.sdp);
      await this.giveTracks(peer);
      const sdp = await pc.createAnswer();
      await pc.setLocalDescription(sdp);
      await this.send(from, { type: "answer", n: payload.n, sdp });
    } else {
      if (payload.n !== peer.n || pc.signalingState !== "have-local-offer") return;
      await pc.setRemoteDescription(payload.sdp);
    }
    await this.addCandidates(pc, peer.early.splice(0));
  }

  private async addCandidates(pc: RTCPeerConnection, candidates: RTCIceCandidateInit[]) {
    // One from before a new attempt no longer fits; the rest still matter.
    for (const candidate of candidates) await pc.addIceCandidate(candidate).catch((cause) => console.warn("[group-calls] Candidate skipped", cause));
  }

  private limitVideo() {
    if (this.view.type !== "video") return;
    const limits = videoLimits(this.peers.size);
    for (const { pc } of this.peers.values()) {
      for (const { sender, receiver } of pc.getTransceivers()) {
        if (receiver.track.kind !== "video") continue;
        const parameters = sender.getParameters();
        const encoding = parameters.encodings?.[0];
        if (!encoding || (encoding.maxBitrate === limits.maxBitrate && encoding.scaleResolutionDownBy === limits.scaleResolutionDownBy)) continue;
        Object.assign(encoding, limits);
        void sender.setParameters(parameters).catch((cause) => console.warn("[group-calls] Could not limit video", cause));
      }
    }
  }

  private listenForVoices() {
    const speaking = [...this.peers.values()].filter(({ pc }) => pc.getReceivers().some((receiver) =>
      receiver.track.kind === "audio" && (receiver.getSynchronizationSources?.()[0]?.audioLevel ?? 0) > 0.02)).map((peer) => peer.session);
    if (speaking.join() !== this.view.speaking.join()) this.update({ speaking });
  }

  toggleMute() {
    const muted = !this.view.muted;
    this.local.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    this.update({ muted });
    void this.checkIn();
  }

  private dropCamera() {
    for (const track of this.local.getVideoTracks()) { track.stop(); this.local.removeTrack(track); }
  }

  /** Really switches the camera off, so its light goes out and no data is used. Throws when it can't be opened. */
  async toggleCamera() {
    if (this.switchingCamera) return;
    await this.setCamera(!this.view.camera);
    void this.checkIn();
  }

  async flipCamera() {
    if (this.switchingCamera || !this.view.camera) return;
    this.facing = this.facing === "user" ? "environment" : "user";
    await this.setCamera(true);
  }

  private async setCamera(on: boolean) {
    this.switchingCamera = true;
    // Phones open one camera at a time, so the old one closes first.
    this.dropCamera();
    let failure: unknown;
    if (on) {
      try {
        const [track] = (await navigator.mediaDevices.getUserMedia({ video: this.videoConstraints() })).getVideoTracks();
        if (this.closed) track.stop();
        else this.local.addTrack(track);
      } catch (cause) { failure = cause; }
    }
    await this.sendPicture();
    this.switchingCamera = false;
    this.update({ local: this.screen ? new MediaStream([...this.local.getAudioTracks(), this.screen]) : new MediaStream(this.local.getTracks()), camera: !!this.local.getVideoTracks().length });
    if (failure) { void this.checkIn(); throw failure; }
  }

  get mirrored() { return this.facing === "user" && !this.screen; }

  private stopMedia() {
    this.local.getTracks().forEach((track) => track.stop());
    if (this.screen) { this.screen.onended = null; this.screen.stop(); this.screen = null; }
  }

  private tellLeft() {
    if (!this.callId) return;
    void db.rpc("leave_group_call", { _call: this.callId, _session: this.session }).then(({ error }) => { if (error) console.error("[group-calls] Could not leave", error); });
  }

  /** The page is closing, which stops ordinary requests half way. */
  private onPageHide = () => {
    if (this.callId && this.token) {
      void fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/leave_group_call`, {
        method: "POST",
        keepalive: true,
        headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${this.token}`, "Content-Type": "application/json", "Content-Profile": "pixel" },
        body: JSON.stringify({ _call: this.callId, _session: this.session }),
      }).catch(() => undefined);
    }
    this.callId = null;
    this.finish("");
  };

  private finish(message: string) {
    if (this.closed) return;
    this.close();
    this.onEnd(message);
  }

  /** Hangs up. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach(clearInterval);
    window.removeEventListener("pagehide", this.onPageHide);
    for (const { pc, outboxTimer } of this.peers.values()) { clearTimeout(outboxTimer); pc.onconnectionstatechange = null; pc.close(); }
    this.peers.clear();
    this.stopMedia();
    if (this.channel) void supabase.removeChannel(this.channel);
    this.tellLeft();
  }
}
