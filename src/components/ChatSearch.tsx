import { useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { format } from "date-fns";
import { Input } from "@/components/ui/input";
import { messagePreview } from "@/lib/messages";
import type { ThreadMessage } from "@/lib/thread";
import { tr } from "@/lib/i18n";

/** Finds words in one chat. The database searches all of it, not only what is on screen. */
export function ChatSearch({ search, nameOf, onPick, onClose }: {
  search: (text: string) => Promise<ThreadMessage[]>;
  nameOf: (senderId: string) => string;
  onPick: (message: ThreadMessage) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<ThreadMessage[] | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const words = text.trim();

  useEffect(() => {
    setFound(null);
    if (words.length < 2) return void setBusy(false);
    let current = true;
    setBusy(true);
    const timer = setTimeout(() => {
      search(words).then((messages) => { if (current) setFound(messages); }, (error: unknown) => {
        console.error("[messages] Could not search", error);
        if (current) setFound("failed");
      }).finally(() => { if (current) setBusy(false); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
    // `search` is new on every render but only changes with the chat, which closes this.
  }, [words]);

  return (
    <div className="shrink-0 border-b border-white/10 bg-[#111015]/90 p-3">
      <div className="flex items-center gap-2">
        <label className="relative block flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input autoFocus value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }} placeholder={tr("Search this chat")} aria-label={tr("Search this chat")} className="h-10 ps-9" />
        </label>
        <button type="button" onClick={onClose} aria-label={tr("Close search")} className="rounded-full p-2 text-zinc-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
      </div>
      {busy && <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin" aria-label={tr("Searching")} />}
      {found === "failed" && <p className="py-4 text-center text-sm text-zinc-400">{tr("Couldn't search. Try again.")}</p>}
      {Array.isArray(found) && (found.length ? (
        <ul className="mt-2 max-h-[40vh] space-y-1 overflow-y-auto">
          {found.map((message) => (
            <li key={message.id}>
              <button type="button" className="w-full rounded-lg px-3 py-2 text-start hover:bg-white/[0.07]" onClick={() => { setBusy(true); void onPick(message).finally(onClose); }}>
                <span className="flex justify-between gap-2 text-xs text-zinc-400"><b className="truncate">{nameOf(message.sender_id)}</b><span className="shrink-0">{format(new Date(message.created_at), "PP")}</span></span>
                <span className="line-clamp-2 break-words text-sm text-zinc-100">{messagePreview(message.content)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="py-4 text-center text-sm text-zinc-400">{tr("No messages with those words.")}</p>)}
    </div>
  );
}
