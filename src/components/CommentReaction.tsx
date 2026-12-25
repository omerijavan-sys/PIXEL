import { useEffect, useRef, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { toast } from "sonner";
import { db, errMessage } from "@/lib/db";
import { POST_REACTIONS, getPostReaction, topReactions, type PostReaction } from "@/lib/reactions";
import { tr } from "@/lib/i18n";

export interface Reaction { user_id: string; reaction: string }

type Target = "comment" | "reel_comment" | "group_post" | "page_post";

/** Like a comment, or a group or Page post, with a tap; hold (or point at it) for the other reactions. */
export function CommentReaction({ type, id, userId, initial }: { type: Target; id: string; userId?: string; initial: Reaction[] }) {
  const isPost = type === "group_post" || type === "page_post";
  const [reactions, setReactions] = useState(initial);
  useEffect(() => setReactions(initial), [initial]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const held = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const mine = reactions.find((reaction) => reaction.user_id === userId);
  const shown = mine ? getPostReaction(mine.reaction) : null;

  const react = async (next: PostReaction | null) => {
    setOpen(false);
    if (!userId || saving) return;
    const before = reactions;
    const others = reactions.filter((reaction) => reaction.user_id !== userId);
    setReactions(next ? [...others, { user_id: userId, reaction: next }] : others);
    setSaving(true);
    const { error } = await db.rpc(isPost ? "react_to_community_post" : "react_to_comment", { _type: type, _id: id, _reaction: next });
    setSaving(false);
    if (!error) return;
    console.error("[comments] Could not react", error);
    setReactions(before);
    toast.error(errMessage(error, tr("Couldn't save your reaction")));
  };
  const later = (ms: number, run: () => void) => { clearTimeout(timer.current); timer.current = setTimeout(run, ms); };

  return (
    <>
      {userId && (
        <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
          <PopoverPrimitive.Anchor asChild>
            <button type="button" aria-label={shown ? tr("Remove {label} reaction", { label: shown.label }) : isPost ? tr("Like post (hold for more reactions)") : tr("Like comment (hold for more reactions)")} aria-pressed={!!shown}
              className={`touch-manipulation select-none py-1 font-semibold hover:text-foreground ${shown?.color ?? ""}`}
              onMouseEnter={() => later(450, () => setOpen(true))} onMouseLeave={() => later(300, () => setOpen(false))}
              onTouchStart={() => { held.current = false; later(400, () => { held.current = true; setOpen(true); }); }} onTouchEnd={() => { if (!held.current) clearTimeout(timer.current); }}
              onContextMenu={(event) => event.preventDefault()}
              onClick={() => { if (held.current) { held.current = false; return; } clearTimeout(timer.current); void react(shown ? null : "like"); }}>
              {shown ? shown.label : tr("Like")}
            </button>
          </PopoverPrimitive.Anchor>
          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content side="top" align="start" sideOffset={4} collisionPadding={8} onOpenAutoFocus={(event) => event.preventDefault()}
              onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={() => later(300, () => setOpen(false))}
              aria-label={tr("Choose a reaction")} className="z-[100] flex gap-0.5 rounded-full border border-white/10 bg-[#15131a] px-2 py-1 shadow-xl">
              {POST_REACTIONS.map((reaction) => (
                <button key={reaction.key} type="button" aria-label={reaction.label} title={reaction.label} onClick={() => void react(reaction.key)}
                  className={`rounded-full p-1 text-2xl leading-none transition-transform hover:scale-125 ${shown?.key === reaction.key ? "bg-white/15" : ""}`}>{reaction.emoji}</button>
              ))}
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
      )}
      {reactions.length > 0 && <span className="flex items-center gap-0.5" aria-label={reactions.length === 1 ? tr("{count} reaction", { count: reactions.length }) : tr("{count} reactions", { count: reactions.length })}><span aria-hidden className="tracking-tighter">{topReactions(reactions).map((reaction) => reaction.emoji).join("")}</span><span aria-hidden>{reactions.length}</span></span>}
    </>
  );
}
