import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BarChart3, Plus } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage } from "@/lib/db";
import { CommunityPostCard } from "@/components/CommunityPostCard";
import { CommunityComposer } from "@/components/CommunityComposer";
import { queryPagePosts, type CommunityPostRow } from "@/lib/community";
import { tr, trText } from "@/lib/i18n";

interface PageRow { id: string; owner_id: string; name: string; category: string; about: string; website: string | null; created_at: string }
const CATEGORIES = ["Business", "Brand", "Artist or band", "Community", "Public figure", "Education", "Other"];

function PageList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [pages, setPages] = useState<PageRow[]>([]);
  const [followers, setFollowers] = useState<{ page_id: string; user_id: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", category: "Business", about: "", website: "" });

  const load = useCallback(async () => {
    const [{ data: p }, { data: f }] = await Promise.all([
      db.from("pages").select("*").order("created_at", { ascending: false }).limit(100),
      db.from("page_followers").select("page_id, user_id"),
    ]);
    setPages((p ?? []) as PageRow[]); setFollowers((f ?? []) as { page_id: string; user_id: string }[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to create a Page"));
    if (form.name.trim().length < 2) return toast.error(tr("Give your Page a name"));
    const { data, error } = await db.from("pages").insert({ ...form, name: form.name.trim(), website: form.website.trim() || null, owner_id: user.id }).select("id").single();
    if (error || !data) return toast.error(errMessage(error));
    await db.from("page_followers").insert({ page_id: data.id, user_id: user.id });
    navigate(`/pages/${data.id}`);
  };

  const mine = pages.filter((p) => p.owner_id === user?.id);
  const others = pages.filter((p) => p.owner_id !== user?.id);
  const card = (p: PageRow) => (
    <Card key={p.id} className="flex cursor-pointer items-center gap-3 p-4 hover:bg-white/5" onClick={() => navigate(`/pages/${p.id}`)}>
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-amber-400 text-lg font-bold text-white">{p.name[0]?.toUpperCase()}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{p.name}</p>
        <p className="text-xs text-muted-foreground">{tr("{trText} · {count} followers", { trText: trText(p.category), count: followers.filter((f) => f.page_id === p.id).length })}</p>
      </div>
    </Card>
  );
  return (
    <PageLayout title={tr("Pages")} subtitle={tr("Follow businesses, brands and creators")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Create Page")}</Button>}>
      {mine.length > 0 && <><h2 className="font-semibold">{tr("Your Pages")}</h2>{mine.map(card)}</>}
      <h2 className="font-semibold">{tr("Discover")}</h2>
      {others.length === 0 && <Empty>{tr("No Pages yet — create the first one.")}</Empty>}
      {others.map(card)}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Create a Page")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder={tr("Page name")} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select aria-label={tr("Category")} className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c} className="text-black">{trText(c)}</option>)}
            </select>
            <Textarea placeholder={tr("About")} maxLength={1000} value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} />
            <Input placeholder={tr("Website (optional)")} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            <Button className="w-full" onClick={() => void create()}>{tr("Create Page")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}

function PageDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const [page, setPage] = useState<PageRow | null | undefined>(undefined);
  const [posts, setPosts] = useState<CommunityPostRow[]>([]);
  const [followers, setFollowers] = useState<string[]>([]);
  const [admins, setAdmins] = useState<string[]>([]);
  const [views, setViews] = useState<number | null>(null);
  const [newAdmin, setNewAdmin] = useState("");

  const load = useCallback(async () => {
    const [{ data: p }, { data: po }, { data: f }, { data: a }] = await Promise.all([
      db.from("pages").select("*").eq("id", id).maybeSingle(),
      queryPagePosts().eq("page_id", id).limit(100),
      db.from("page_followers").select("user_id").eq("page_id", id),
      db.from("page_admins").select("user_id").eq("page_id", id),
    ]);
    setPage((p as PageRow | null) ?? null); setPosts((po ?? []) as unknown as CommunityPostRow[]);
    setFollowers(((f ?? []) as { user_id: string }[]).map((x) => x.user_id));
    setAdmins(((a ?? []) as { user_id: string }[]).map((x) => x.user_id));
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (user) void db.from("page_post_views").insert({ page_id: id, viewer_id: user.id }); }, [id, user]);

  const isAdmin = Boolean(user && page && (page.owner_id === user.id || admins.includes(user.id)));
  useEffect(() => {
    if (!isAdmin) return;
    void db.from("page_post_views").select("id", { count: "exact", head: true }).eq("page_id", id).then(({ count }) => setViews(count ?? 0));
  }, [isAdmin, id]);

  if (page === undefined) return <PageLayout title={tr("Page")}><Empty>{tr("Loading…")}</Empty></PageLayout>;
  if (page === null) return <PageLayout title={tr("Page")}><Empty>{tr("This Page doesn't exist.")}</Empty></PageLayout>;
  const following = Boolean(user && followers.includes(user.id));

  const toggleFollow = async () => {
    if (!user) return toast.info(tr("Sign in to follow"));
    const { error } = following
      ? await db.from("page_followers").delete().eq("page_id", id).eq("user_id", user.id)
      : await db.from("page_followers").insert({ page_id: id, user_id: user.id });
    if (error) return toast.error(errMessage(error));
    void load();
  };
  const addAdmin = async () => {
    const { data: prof } = await db.from("profiles").select("id").ilike("username", newAdmin.trim().replace(/^@/, "")).maybeSingle();
    if (!prof) return toast.error(tr("No one with that username"));
    const { error } = await db.from("page_admins").insert({ page_id: id, user_id: prof.id });
    if (error) return toast.error(errMessage(error));
    setNewAdmin(""); toast.success(tr("Admin added")); void load();
  };

  return (
    <PageLayout title={page.name} subtitle={tr("{trText} · {count} followers", { trText: trText(page.category), count: followers.length })}
      action={<Button variant={following ? "secondary" : "default"} onClick={() => void toggleFollow()}>{following ? tr("Following") : tr("Follow")}</Button>}>
      {page.about && <Card className="p-4 text-sm">{page.about}{page.website && <a className="mt-2 block text-sky-300 hover:underline" href={page.website} target="_blank" rel="noopener noreferrer">{page.website}</a>}</Card>}
      <ReportButton type="page" id={page.id} ownerId={page.owner_id} />
      {isAdmin && (
        <Card className="space-y-3 p-4">
          <p className="flex items-center gap-2 font-semibold"><BarChart3 className="h-4 w-4" /> {tr("Page insights")}</p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div><p className="text-xl font-bold">{followers.length}</p><p className="text-xs text-muted-foreground">{tr("Followers")}</p></div>
            <div><p className="text-xl font-bold">{posts.length}</p><p className="text-xs text-muted-foreground">{tr("Posts")}</p></div>
            <div><p className="text-xl font-bold">{views ?? "…"}</p><p className="text-xs text-muted-foreground">{tr("Page views")}</p></div>
          </div>
          <CommunityComposer userId={user!.id} maxLength={3000} placeholder={tr("Post as {name}…", { name: page.name })} label={tr("Write a Page post")} button={tr("Publish")}
            save={async (post) => {
              const result = await db.from("page_posts").insert({ page_id: id, author_id: user!.id, ...post });
              if (!result.error) void load();
              return result;
            }} />
          {page.owner_id === user?.id && (
            <div className="flex gap-2">
              <Input placeholder={tr("Add an admin by @username")} value={newAdmin} onChange={(e) => setNewAdmin(e.target.value)} />
              <Button variant="secondary" onClick={() => void addAdmin()}>{tr("Add")}</Button>
            </div>
          )}
        </Card>
      )}
      {posts.length === 0 && <Empty>{tr("No posts yet.")}</Empty>}
      {posts.map((p) => (
        <CommunityPostCard key={p.id} type="page_post" post={p} userId={user?.id} canModerate={isAdmin} onRemoved={(gone) => setPosts((all) => all.filter((one) => one.id !== gone))}
          avatar={<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-amber-400 font-bold text-white">{page.name[0]?.toUpperCase()}</div>}
          heading={<b>{page.name}</b>} />
      ))}
    </PageLayout>
  );
}

export default function Pages() {
  const { pageId } = useParams();
  return pageId ? <PageDetail id={pageId} /> : <PageList />;
}
