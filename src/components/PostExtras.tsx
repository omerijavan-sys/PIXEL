import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Repeat2 } from "lucide-react";
import { db } from "@/lib/db";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { RichText } from "@/components/RichText";
import { formatDistanceToNow } from "date-fns";
import { tr } from "@/lib/i18n";

/** Poll attached to a post: one vote per person, changeable, results shown after voting. */
export function PollBlock({ postId, options }: { postId: string; options: string[] }) {
  const { user } = useAuth();
  const [votes, setVotes] = useState<{ user_id: string; option_index: number }[]>([]);

  const load = async () => {
    const { data } = await db.from("poll_votes").select("user_id, option_index").eq("post_id", postId);
    setVotes((data ?? []) as { user_id: string; option_index: number }[]);
  };
  useEffect(() => { void load(); }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = votes.find((v) => v.user_id === user?.id)?.option_index;
  const vote = async (index: number) => {
    if (!user) return toast.info(tr("Sign in to vote"));
    const { error } = mine === index
      ? await db.from("poll_votes").delete().eq("post_id", postId).eq("user_id", user.id)
      : await db.from("poll_votes").upsert({ post_id: postId, user_id: user.id, option_index: index });
    if (error) return toast.error(tr("Couldn't save your vote"));
    void load();
  };

  return (
    <div className="space-y-2 px-3 pb-2 sm:px-4">
      {options.map((option, i) => {
        const count = votes.filter((v) => v.option_index === i).length;
        const pct = votes.length ? Math.round((count / votes.length) * 100) : 0;
        return (
          <button key={i} onClick={() => void vote(i)} className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-start text-sm ${mine === i ? "border-fuchsia-400" : "border-white/15"}`}>
            <span className="absolute inset-y-0 start-0 bg-fuchsia-500/25" style={{ width: `${pct}%` }} />
            <span className="relative flex justify-between gap-2"><span>{option}</span><span className="text-zinc-300">{pct}% · {count}</span></span>
          </button>
        );
      })}
      <p className="text-xs text-zinc-400">{votes.length === 1 ? tr("{count} vote", { count: votes.length }) : tr("{count} votes", { count: votes.length })}</p>
    </div>
  );
}

interface OriginalPost {
  id: string; caption: string | null; image_url: string | null; photos: string[] | null; created_at: string;
  profiles: { id: string; username: string } | null;
}

/** The post that a repost points to. */
export function RepostEmbed({ postId }: { postId: string }) {
  const [original, setOriginal] = useState<OriginalPost | null | undefined>(undefined);
  useEffect(() => {
    void db.from("posts").select("id, caption, image_url, photos, created_at, profiles:user_id (id, username)").eq("id", postId).maybeSingle()
      .then(({ data }) => setOriginal((data as unknown as OriginalPost | null) ?? null));
  }, [postId]);

  if (original === undefined) return null;
  return (
    <div className="mx-3 mb-3 overflow-hidden rounded-xl border border-white/15 bg-black/30 sm:mx-4">
      {original ? (
        <>
          {original.photos && original.photos.length > 1 ? <div className="relative aspect-[4/5] w-full"><PhotoCarousel photos={original.photos} alt={tr("Original post")} /></div>
            : original.image_url && <ProtectedImage src={original.image_url} bucket="posts" alt={tr("Original post")} className="max-h-80 w-full object-cover" />}
          <div className="p-3 text-sm">
            <p className="flex items-center gap-1 text-xs text-zinc-400"><Repeat2 className="h-3 w-3" />
              <Link to={`/profile/${original.profiles?.id}`} className="font-semibold text-zinc-200">{original.profiles?.username}</Link>
              · {formatDistanceToNow(new Date(original.created_at), { addSuffix: true })}</p>
            {original.caption && <p className="mt-1 text-zinc-200"><RichText text={original.caption} /></p>}
          </div>
        </>
      ) : <p className="p-3 text-sm text-zinc-400">{tr("This post isn't available.")}</p>}
    </div>
  );
}
