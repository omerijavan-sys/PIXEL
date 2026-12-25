// What a spoken request asks PIXEL to do. Music and navigation run in the app; everything else goes to Aurora.

export type Shelf = "popular" | "kenya" | "africa" | "amapiano" | "gospel" | "hiphop" | "rnb" | "pop";

export type Intent =
  | { type: "play"; query: string }
  | { type: "shelf"; shelf: Shelf }
  | { type: "dj"; shelf: Shelf }
  | { type: "dj_off" }
  | { type: "next" }
  | { type: "replay" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "navigate"; path: string; page: string }
  | { type: "chat" };

export const PAGES: Record<string, string> = {
  home: "/home", feed: "/home", reels: "/reels", explore: "/explore", search: "/explore", messages: "/messages",
  chats: "/messages", inbox: "/messages", notifications: "/notifications", profile: "/profile", settings: "/settings",
  music: "/music", "music hub": "/music", friends: "/friends", groups: "/groups", marketplace: "/marketplace",
  events: "/events", premium: "/premium", aura: "/aura", saved: "/saved", live: "/live", camera: "/camera",
  create: "/create", jobs: "/jobs", watch: "/watch", sports: "/sports", appearance: "/settings/appearance",
  privacy: "/settings/privacy", playlists: "/music",
};

const SHELF_WORDS: [RegExp, Shelf][] = [
  [/\bkenya(n)?\b|\bgengetone\b|\bkenyan music\b/, "kenya"],
  [/\bafro ?beats?\b|\bbongo\b|\bafrican\b|\bnaija\b/, "africa"],
  [/\bamapiano\b|\bpiano\b/, "amapiano"],
  [/\bgospel\b|\bworship\b|\bpraise\b|\bchristian\b/, "gospel"],
  [/\bhip ?hop\b|\brap\b/, "hiphop"],
  [/\br ?(and|&|n) ?b\b|\brnb\b/, "rnb"],
  [/\bpop\b/, "pop"],
  [/\btop\b|\bpopular\b|\btrending\b|\bhits\b/, "popular"],
];

const shelfIn = (s: string): Shelf | null => SHELF_WORDS.find(([re]) => re.test(s))?.[1] ?? null;
const GENERIC = /^(some |a |the |any |my )?(music|songs?|tunes|something|anything|beats|jams)( (for me|please|now))?$/;

/** Drops "Hey Aurora", politeness and the trailing full stop, so "Hey Aurora, could you play Sukari please." is "play sukari". */
export function cleanRequest(heard: string): string {
  return heard
    .toLowerCase()
    .replace(/[“”"!?.,]+/g, " ")
    .replace(/^\s*((hey|hi|hello|ok|okay|yo)\s+)?(aurora|laura|arora)\b\s*/, "")
    .replace(/^\s*(please|can you|could you|would you|will you|i want you to|i'd like you to)\s+/g, "")
    .replace(/^\s*(please)\s+/, "")
    .replace(/\s+(please|for me|now)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseIntent(heard: string): Intent {
  const s = cleanRequest(heard);
  if (!s) return { type: "chat" };

  if (/^(stop|end|turn off|quit|no more)( being)?( the| my)? dj( mode)?$/.test(s)) return { type: "dj_off" };
  const dj = s.match(/^(be|become|act as) (the |my |a )?dj\b(.*)$/) ?? s.match(/^dj( mode)?\b(.*)$/) ?? s.match(/^(start|turn on) (the )?dj( mode)?\b(.*)$/);
  if (dj) return { type: "dj", shelf: shelfIn(s) ?? "popular" };

  if (/^(next|skip)( (song|track|one|this))?$|^(play )?(the )?next (song|track|one)$/.test(s)) return { type: "next" };
  if (/^(replay|restart|play (it|this|that) again|start (it |this |the song )?(again|over)|play again)( (song|track))?$/.test(s)) return { type: "replay" };
  if (/^(pause|stop)( (the|this))?( (music|song|track|playing))?$|^(mute|be quiet|quiet)$/.test(s)) return { type: "pause" };
  if (/^(resume|continue|unpause)( (the|my))?( (music|song|track|playing))?$|^(keep|carry on) playing$/.test(s)) return { type: "resume" };

  const play = s.match(/^(play|put on|start playing|i want to hear|let me hear|throw on)\s+(.+)$/);
  if (play) {
    const what = play[2].replace(/\s+(on pixel|in (the )?music hub)$/, "").trim();
    const shelf = shelfIn(what);
    if (GENERIC.test(what)) return { type: "shelf", shelf: "popular" };
    if (shelf && /^(some |a |the |any )?(\w+ ?){1,3}(music|songs?|hits|vibes|mix|playlist|tunes)?$/.test(what) && what.split(" ").length <= 4 && !/\bby\b/.test(what)) {
      return { type: "shelf", shelf };
    }
    return { type: "play", query: what.replace(/^(the )?(song|track) /, "") };
  }

  const nav = s.match(/^(open|go to|go|take me to|show( me)?|bring up|navigate to|switch to)\s+(my |the )?(.+?)( page| tab| screen)?$/);
  if (nav) {
    const page = nav[4].trim();
    if (PAGES[page]) return { type: "navigate", path: PAGES[page], page };
  }
  return { type: "chat" };
}
