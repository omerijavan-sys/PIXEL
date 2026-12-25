import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { CommunityPostCard } from "@/components/CommunityPostCard";
import { Empty, PageLayout } from "@/components/PageLayout";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuth } from "@/contexts/AuthContext";
import { queryGroupPosts, queryPagePosts, type CommunityPostRow, type CommunityType } from "@/lib/community";
import { db } from "@/lib/db";
import { tr } from "@/lib/i18n";

type Loaded = { post: CommunityPostRow; place: { id: string; name: string }; author: { id: string; username: string; full_name: string | null; avatar_url: string | null } | null; runs: boolean };

/** One group or Page post on its own, where links and notifications lead. */
export default function CommunityPost({ type }: { type: CommunityType }) {
  const { postId } = useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<Loaded | "loading" | "missing" | "failed">("loading");
  const group = type === "group_post";
  const back = group ? "/groups" : "/pages";
  const userId = user?.id;

  const load = useCallback(async () => {
    setState("loading");
    const { data, error } = await (group ? queryGroupPosts() : queryPagePosts()).eq("id", postId).maybeSingle();
    if (error) { console.error("[community] Could not load post", error); return setState(error.code === "22P02" ? "missing" : "failed"); }
    if (!data) return setState("missing");
    const post = data as unknown as CommunityPostRow;
    const [{ data: place }, { data: author }, { data: runs }] = await Promise.all([
      db.from(group ? "community_groups" : "pages").select("id, name").eq("id", group ? post.group_id : post.page_id).maybeSingle(),
      group ? db.from("profiles").select("id, username, full_name, avatar_url").eq("id", post.user_id).maybeSingle() : Promise.resolve({ data: null }),
      userId ? db.rpc("runs_community_post", { _group_post: group ? post.id : null, _page_post: group ? null : post.id }) : Promise.resolve({ data: false }),
    ]);
    setState(place ? { post, place, author, runs: runs === true } : "missing");
  }, [group, postId, userId]);
  useEffect(() => { if (!loading) void load(); }, [load, loading]);

  const name = typeof state === "object" ? (group ? state.author?.full_name || state.author?.username || tr("PIXEL member") : state.place.name) : "";
  return (
    <PageLayout title={tr("Post")}>
      <Link to={typeof state === "object" ? `${back}/${state.place.id}` : back} className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="h-4 w-4" />{typeof state === "object" ? state.place.name : group ? tr("All groups") : tr("Pages")}</Link>
      {state === "loading" ? <Empty>{tr("Loading…")}</Empty>
        : state === "failed" ? <Empty>{tr("Couldn't load this post.")} <button type="button" className="underline" onClick={() => void load()}>{tr("Try again")}</button></Empty>
        : state === "missing" ? <Empty>{group ? tr("This post isn't available. It may have been deleted, or it's in a group you're not a member of.") : tr("This post isn't available. It may have been deleted.")}
            {!user && <> <Link to={`/auth?next=${encodeURIComponent(`${back}/post/${postId}`)}`} className="text-primary underline">{tr("Sign in")}</Link></>}</Empty>
        : <CommunityPostCard key={state.post.id} type={type} post={state.post} userId={userId} canModerate={state.runs} open={!!user}
            avatar={<Avatar className="h-10 w-10"><AvatarImage src={state.author?.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{name[0]?.toUpperCase()}</AvatarFallback></Avatar>}
            heading={<><Link to={group ? `/profile/${state.post.user_id}` : `/pages/${state.place.id}`} className="font-semibold hover:underline">{name}</Link>
              {group && <><span className="text-muted-foreground"> ▸ </span><Link to={`/groups/${state.place.id}`} className="font-semibold hover:underline">{state.place.name}</Link></>}</>}
            onRemoved={() => navigate(`${back}/${state.place.id}`, { replace: true })} />}
    </PageLayout>
  );
}
