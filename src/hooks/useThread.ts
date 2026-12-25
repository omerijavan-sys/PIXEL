import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { THREAD_PAGE, addEarlier, likePattern, onlyWords, showMessage, type ThreadMessage } from "@/lib/thread";

type Message = ThreadMessage & { reply_to?: string | null };
type Query = PromiseLike<{ data: unknown; error: unknown }> & {
  lte: (column: string, value: string) => Query; ilike: (column: string, value: string) => Query;
  in: (column: string, values: string[]) => Query; limit: (count: number) => Query;
  not: (column: string, operator: string, value: null) => Query;
};

/** The chat's scrolling part. Messages draws it for phones and for computers; only one of them shows. */
const threadOnScreen = () => [...document.querySelectorAll<HTMLElement>("[data-thread]")].find((one) => one.offsetParent);

/** Loads a chat from its newest message back, a page at a time, and finds messages in all of it.
 *  `query` starts a request for this chat's messages, the newest first. */
export function useThread<T extends Message>({ chat, query, messages, setMessages, onLoaded }: {
  chat: string | null;
  query: (chat: string) => unknown;
  messages: T[];
  setMessages: Dispatch<SetStateAction<T[]>>;
  /** For what goes with them, such as reactions. */
  onLoaded?: (messages: T[], first: boolean) => void;
}) {
  const current = useRef(chat);
  current.current = chat;
  const latest = useRef({ query, onLoaded });
  latest.current = { query, onLoaded };
  const start = (id: string) => latest.current.query(id) as Query;
  const [earlier, setEarlier] = useState<"yes" | "loading" | "no">("no");
  const jumping = useRef<string | null>(null);
  const place = useRef<{ thread: HTMLElement; fromEnd: number } | null>(null);

  // Only a new last message moves the chat to its end; earlier ones and edits leave you where you were.
  const newestId = messages[messages.length - 1]?.id;
  const arrived = useRef<string | null>(null);
  useEffect(() => {
    const thread = threadOnScreen();
    if (!newestId || !thread) return;
    // Opening a chat starts at its end; a message that arrives later slides into view.
    thread.scrollTo({ top: thread.scrollHeight, behavior: arrived.current === chat ? "smooth" : "auto" });
    arrived.current = chat;
  }, [newestId, chat]);
  useLayoutEffect(() => {
    if (jumping.current) showMessage(jumping.current);
    else if (place.current) place.current.thread.scrollTop = place.current.thread.scrollHeight - place.current.fromEnd;
    jumping.current = place.current = null;
  }, [messages]);

  // Messages that were answered, but are further back than what is shown.
  const [quoted, setQuoted] = useState<Record<string, T | null>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => { asked.current = new Set(); setQuoted({}); }, [chat]);
  // A quote makes its message taller; stay at the end if that is where you were.
  useLayoutEffect(() => {
    const thread = threadOnScreen();
    if (thread && thread.scrollHeight - thread.scrollTop - thread.clientHeight < 200) thread.scrollTop = thread.scrollHeight;
  }, [quoted]);
  useEffect(() => {
    if (!chat) return;
    const shown = new Set(messages.map((message) => message.id));
    const missing = [...new Set(messages.flatMap((message) => message.reply_to && !shown.has(message.reply_to) && !asked.current.has(message.reply_to) ? [message.reply_to] : []))].slice(0, THREAD_PAGE);
    if (!missing.length) return;
    missing.forEach((id) => asked.current.add(id));
    void start(chat).in("id", missing).then(({ data, error }) => {
      if (error) { console.error("[messages] Could not load quoted messages", error); return; }
      const rows = (data ?? []) as T[];
      if (current.current === chat) setQuoted((all) => ({ ...all, ...Object.fromEntries(missing.map((id) => [id, rows.find((row) => row.id === id) ?? null])) }));
    });
  }, [chat, messages]);
  /** The message this one answers: `undefined` while that isn't known yet, `null` when it was unsent. */
  const answeredBy = (message: T): T | null | undefined => messages.find((other) => other.id === message.reply_to) ?? quoted[message.reply_to ?? ""];

  // Pinned messages, which can be much further back.
  const [pinned, setPinned] = useState<T[]>([]);
  const loadPinned = useCallback(async () => {
    const id = current.current;
    if (!id) return;
    const { data, error } = await start(id).not("pinned_at", "is", null).limit(3);
    if (error) console.error("[messages] Could not load pinned messages", error);
    else if (current.current === id) setPinned(((data ?? []) as T[]).filter((message) => message.pinned_at));
  }, []);
  useEffect(() => { setPinned([]); void loadPinned(); }, [chat, loadPinned]);
  const pinnedNow = useRef(pinned);
  pinnedNow.current = pinned;
  /** Call when a message changed or went, in case it was pinned. */
  const checkPinned = useCallback((message: { id: string; pinned_at?: string | null }) => {
    if (message.pinned_at || pinnedNow.current.some((other) => other.id === message.id)) void loadPinned();
  }, [loadPinned]);

  // Disappearing messages go from the screen when their time is up. The database hides them at the same moment.
  const nextToGo = messages.reduce((soonest, message) => Math.min(soonest, message.expires_at ? Date.parse(message.expires_at) : Infinity), Infinity);
  useEffect(() => {
    const wait = nextToGo - Date.now();
    if (wait > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(() => {
      setMessages((shown) => shown.filter((message) => !message.expires_at || Date.parse(message.expires_at) > Date.now()));
      void loadPinned();
    }, Math.max(wait, 0) + 50);
    return () => clearTimeout(timer);
  }, [nextToGo, setMessages, loadPinned]);

  /** The newest page. False if it couldn't be loaded or another chat was opened meanwhile. */
  const loadNewest = useCallback(async (id: string) => {
    setMessages([]);
    setEarlier("no");
    const { data, error } = await start(id).limit(THREAD_PAGE);
    if (current.current !== id) return false;
    if (error) throw error;
    const newest = ((data ?? []) as T[]).reverse();
    setMessages((live) => [...newest, ...live.filter((message) => !newest.some((other) => other.id === message.id))]);
    setEarlier(newest.length === THREAD_PAGE ? "yes" : "no");
    latest.current.onLoaded?.(newest, true);
    return true;
  }, [setMessages]);

  /** Adds the messages before those shown: one page, or all back to one that was looked for. */
  const loadEarlier = async (back?: string) => {
    if (!chat || !messages.length || earlier !== "yes") return;
    const thread = threadOnScreen();
    setEarlier("loading");
    let older: T[] = [];
    let more = true;
    let before = messages[0].created_at;
    const size = back ? 500 : THREAD_PAGE;
    do {
      const { data, error } = await start(chat).lte("created_at", before).limit(size);
      if (current.current !== chat) return;
      if (error) { setEarlier("yes"); throw error; }
      const page = ((data ?? []) as T[]).reverse();
      older = addEarlier(older, page);
      more = page.length === size && page[0].created_at !== before;
      before = page[0]?.created_at ?? before;
    } while (back && more && !older.some((message) => message.id === back));
    setEarlier(more ? "yes" : "no");
    if (back) jumping.current = back;
    else if (thread) place.current = { thread, fromEnd: thread.scrollHeight - thread.scrollTop };
    setMessages((shown) => addEarlier(shown, older));
    latest.current.onLoaded?.(older, false);
  };

  const search = async (text: string): Promise<ThreadMessage[]> => {
    if (!chat) return [];
    const { data, error } = await start(chat).ilike("content", likePattern(text)).limit(50);
    if (error) throw error;
    return onlyWords((data ?? []) as T[], text);
  };
  const goTo = async (id: string) => { if (!showMessage(id)) await loadEarlier(id); };

  return { earlier, loadNewest, loadEarlier, search, goTo, answeredBy, pinned, checkPinned };
}
