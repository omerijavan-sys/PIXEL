import { deleteMyContent } from "@/lib/delete-content";
import { openedForNew } from "@/lib/open-on-arrival";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bookmark, BookmarkCheck, Images, Link2, MapPin, Plus, Search } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { PhotoPicker } from "@/components/PhotoPicker";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { shareUrl } from "@/lib/app-url";
import { db, errMessage } from "@/lib/db";
import { likePattern } from "@/lib/thread";
import { withPhotos } from "@/lib/upload-photos";
import { tr, trText } from "@/lib/i18n";

interface Listing { id: string; seller_id: string; title: string; description: string; price: number; currency: string; category: string; location: string; image_url: string | null; photos: string[] | null; status: string }
const CATEGORIES = ["Vehicles", "Property", "Electronics", "Fashion", "Home & garden", "Services", "Other"];
const SORTS = [["newest", tr("Newest first")], ["cheap", tr("Lowest price first")], ["dear", tr("Highest price first")]] as const;
const PAGE = 60;
const EMPTY_FORM = { title: "", description: "", price: "", currency: "KES", category: "Other", location: "" };
const priceOf = (item: Listing) => (Number(item.price) === 0 ? tr("Free") : `${item.currency} ${Number(item.price).toLocaleString()}`);
const field = "w-full rounded-md border border-white/15 bg-transparent p-2 text-sm";

export default function Marketplace() {
  const { user } = useAuth();
  const userId = user?.id;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const itemId = params.get("item");
  const [items, setItems] = useState<Listing[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [limit, setLimit] = useState(PAGE);
  const [view, setView] = useState<"all" | "saved" | "mine">("all");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>("newest");
  const [saved, setSaved] = useState<string[]>([]);
  const [open, setOpen] = useState(openedForNew);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [saving, setSaving] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);

  useEffect(() => {
    if (!userId) return setSaved([]);
    void db.from("saved_listings").select("listing_id").order("created_at", { ascending: false }).limit(200)
      .then(({ data, error }) => {
        if (error) console.error("[marketplace] Could not load saved items", error);
        setSaved(((data ?? []) as { listing_id: string }[]).map((row) => row.listing_id));
      });
  }, [userId]);

  // What was saved is read when "Saved" opens, so taking one off doesn't make it jump away at once.
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    let query = db.from("marketplace_listings").select("*");
    if (view === "saved") query = query.in("id", savedRef.current);
    if (view === "mine") query = query.eq("seller_id", userId);
    if (cat !== "All") query = query.eq("category", cat);
    const words = q.replace(/[(),."]/g, " ").trim();
    if (words) query = query.or(`title.ilike.${likePattern(words)},description.ilike.${likePattern(words)}`);
    if (min && Number(min) >= 0) query = query.gte("price", Number(min));
    if (max && Number(max) >= 0) query = query.lte("price", Number(max));
    if (sort !== "newest") query = query.order("price", { ascending: sort === "cheap" });
    const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);
    if (turn !== latest.current) return;
    if (error) console.error("[marketplace] Could not load listings", error);
    else setItems((data ?? []) as Listing[]);
    setState(error ? "failed" : "ready");
  }, [view, userId, cat, q, min, max, sort, limit]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), q || min || max ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, q, min, max]);

  // The open listing is in the address, so it can be shared and the back button closes it.
  useEffect(() => {
    if (!itemId) return setSelected(null);
    let current = true;
    void db.from("marketplace_listings").select("*").eq("id", itemId).maybeSingle().then(({ data }) => {
      if (!current) return;
      if (data) return setSelected(data as Listing);
      toast.info(tr("That listing isn't available any more."));
      setParams({}, { replace: true });
    });
    return () => { current = false; };
  }, [itemId, setParams]);
  const show = (item: Listing) => { setSelected(item); setParams({ item: item.id }); };
  const close = () => { setSelected(null); setParams({}, { replace: true }); };

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to sell"));
    const price = Number(form.price);
    if (form.title.trim().length < 2 || !Number.isFinite(price) || price < 0) return toast.error(tr("Add a title and a valid price"));
    setSaving(true);
    try {
      const { error } = await withPhotos(user.id, files, (urls) => db.from("marketplace_listings")
        .insert({ ...form, title: form.title.trim(), price, image_url: urls[0] ?? null, photos: urls.length > 1 ? urls : null, seller_id: user.id }));
      if (error) throw error;
      setOpen(false); setFiles([]); setForm(EMPTY_FORM);
      toast.success(tr("Listing published")); void load();
    } catch (error) { toast.error(errMessage(error)); } finally { setSaving(false); }
  };

  const toggleSaved = async (id: string) => {
    if (!userId) return void toast.info(tr("Sign in to save items"));
    const had = saved.includes(id);
    setSaved((all) => had ? all.filter((other) => other !== id) : [id, ...all]);
    const { error } = had
      ? await db.from("saved_listings").delete().eq("user_id", userId).eq("listing_id", id)
      : await db.from("saved_listings").insert({ user_id: userId, listing_id: id });
    if (!error || error.code === "23505") return;
    console.error("[marketplace] Could not save the item", error);
    setSaved((all) => had ? [id, ...all] : all.filter((other) => other !== id));
    toast.error(tr("Could not save. Try again."));
  };
  const setStatus = async (id: string, status: string) => {
    const { error } = await db.from("marketplace_listings").update({ status }).eq("id", id);
    if (error) return void toast.error(errMessage(error));
    close(); void load();
  };
  const remove = async (id: string) => {
    if (!window.confirm(tr("Delete this listing? This can't be undone."))) return;
    try { await deleteMyContent("listing", id); } catch (error) { toast.error(errMessage(error)); return; }
    close(); void load();
  };
  const copyLink = async (id: string) => {
    const url = shareUrl(`/marketplace?item=${id}`);
    try { await navigator.clipboard.writeText(url); toast.success(tr("Link copied")); } catch { toast.info(url); }
  };
  const saveButton = (id: string, className: string) => (
    <button type="button" aria-pressed={saved.includes(id)} aria-label={saved.includes(id) ? tr("Remove from saved") : tr("Save item")} title={saved.includes(id) ? tr("Remove from saved") : tr("Save item")}
      onClick={(event) => { event.stopPropagation(); void toggleSaved(id); }} className={className}>
      {saved.includes(id) ? <BookmarkCheck className="h-4 w-4 text-fuchsia-300" /> : <Bookmark className="h-4 w-4" />}
    </button>
  );
  const filtering = !!q.trim() || cat !== "All" || !!min || !!max;

  return (
    <PageLayout title={tr("Marketplace")} subtitle={tr("Buy and sell with people near you")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Sell")}</Button>}>
      {user && <div className="flex flex-wrap gap-2">
        {([["all", tr("All items")], ["saved", tr("Saved")], ["mine", tr("Your listings")]] as const).map(([key, label]) => (
          <Button key={key} size="sm" variant={view === key ? "default" : "secondary"} onClick={() => { setView(key); setLimit(PAGE); }}>{label}</Button>
        ))}
      </div>}
      <div className="relative"><Search className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="ps-9" placeholder={tr("Search Marketplace")} aria-label={tr("Search Marketplace")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Input type="number" inputMode="decimal" min={0} value={min} onChange={(e) => setMin(e.target.value)} placeholder={tr("Lowest price")} aria-label={tr("Lowest price")} />
        <Input type="number" inputMode="decimal" min={0} value={max} onChange={(e) => setMax(e.target.value)} placeholder={tr("Highest price")} aria-label={tr("Highest price")} />
        <select aria-label={tr("Sort by")} className={`${field} col-span-2 sm:col-span-1`} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          {SORTS.map(([key, label]) => <option key={key} value={key} className="text-black">{label}</option>)}
        </select>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {["All", ...CATEGORIES].map((c) => <Button key={c} size="sm" variant={cat === c ? "default" : "secondary"} className="shrink-0" onClick={() => setCat(c)}>{trText(c)}</Button>)}
      </div>
      {state === "loading" && <Empty>{tr("Loading…")}</Empty>}
      {state === "failed" && <Empty>{tr("Couldn't load the listings.")} <button type="button" className="underline" onClick={() => void load()}>{tr("Try again")}</button></Empty>}
      {state === "ready" && items.length === 0 && <Empty>{filtering ? tr("Nothing matches your search.") : view === "saved" ? tr("Items you save show here. Only you can see them.") : view === "mine" ? tr("You haven't listed anything yet.") : tr("Nothing listed yet.")}</Empty>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((i) => (
          <Card key={i.id} className="relative overflow-hidden">
            <button type="button" className="block w-full text-start" onClick={() => show(i)}>
              <span className="relative block aspect-square bg-white/5">
                {i.image_url && <ProtectedImage src={i.image_url} bucket="posts" alt={i.title} loading="lazy" className="h-full w-full object-cover" />}
                {i.photos && i.photos.length > 1 && <span className="absolute bottom-2 start-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white"><Images className="h-3 w-3" aria-label={tr("{count} photos", { count: i.photos.length })} />{i.photos.length}</span>}
              </span>
              <span className="block p-2">
                <span className="block font-semibold">{priceOf(i)}{i.status === "sold" && <span className="ms-2 rounded bg-red-500/30 px-1 text-xs">{tr("Sold")}</span>}</span>
                <span className="block truncate text-sm">{i.title}</span>
                {i.location && <span className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{i.location}</span></span>}
              </span>
            </button>
            {i.seller_id !== userId && saveButton(i.id, "absolute end-2 top-2 rounded-full bg-black/60 p-2 text-white hover:bg-black/80")}
          </Card>
        ))}
      </div>
      {state === "ready" && items.length === limit && <Button variant="outline" className="w-full" onClick={() => setLimit(limit + PAGE)}>{tr("Show more")}</Button>}
      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {selected && (<>
            <DialogHeader><DialogTitle className="break-words pe-6">{selected.title}</DialogTitle></DialogHeader>
            {selected.photos && selected.photos.length > 1
              ? <div className="relative aspect-square max-h-[50dvh] w-full overflow-hidden rounded-lg bg-black/40"><PhotoCarousel photos={selected.photos} alt={selected.title} /></div>
              : selected.image_url && <ProtectedImage src={selected.image_url} bucket="posts" alt={selected.title} className="max-h-[50dvh] w-full rounded-lg object-contain" />}
            <p className="text-lg font-bold">{priceOf(selected)}{selected.status === "sold" && <span className="ms-2 rounded bg-red-500/30 px-1.5 py-0.5 text-xs font-medium">{tr("Sold")}</span>}</p>
            <p className="text-sm text-muted-foreground">{trText(selected.category)}{selected.location && ` · ${selected.location}`}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{selected.description}</p>
            <div className="flex flex-wrap gap-2">
              {selected.seller_id === user?.id ? <>
                <Button variant="secondary" onClick={() => void setStatus(selected.id, selected.status === "sold" ? "active" : "sold")}>{selected.status === "sold" ? tr("Mark available") : tr("Mark as sold")}</Button>
                <Button variant="ghost" className="text-destructive" onClick={() => void remove(selected.id)}>{tr("Delete")}</Button>
              </> : <>
                <Button className="flex-1" onClick={() => navigate(user ? `/messages?with=${selected.seller_id}` : "/auth")}>{tr("Message seller")}</Button>
                <Button variant="secondary" className="gap-1.5" aria-pressed={saved.includes(selected.id)} onClick={() => void toggleSaved(selected.id)}>{saved.includes(selected.id) ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}{saved.includes(selected.id) ? tr("Saved") : tr("Save")}</Button>
              </>}
              <Button variant="ghost" size="icon" aria-label={tr("Copy link")} title={tr("Copy link")} onClick={() => void copyLink(selected.id)}><Link2 className="h-4 w-4" /></Button>
            </div>
            <ReportButton type="listing" id={selected.id} ownerId={selected.seller_id} />
          </>)}
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("Create listing")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <PhotoPicker files={files} onChange={setFiles} max={10} disabled={saving} />
            <Input placeholder={tr("Title")} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <div className="flex gap-2">
              <Input className="w-24" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} aria-label={tr("Currency")} />
              <Input type="number" min={0} placeholder={tr("Price (0 = free)")} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </div>
            <select aria-label={tr("Category")} className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c} className="text-black">{trText(c)}</option>)}
            </select>
            <Input placeholder={tr("Location")} maxLength={120} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <Textarea placeholder={tr("Describe your item")} maxLength={4000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <Button className="w-full" disabled={saving} onClick={() => void create()}>{saving ? tr("Publishing…") : tr("Publish")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
