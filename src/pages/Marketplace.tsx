import { deleteMyContent } from "@/lib/delete-content";
import { openedForNew } from "@/lib/open-on-arrival";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MapPin, Plus, Search } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { PageLayout, Empty } from "@/components/PageLayout";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { db, errMessage, uploadMedia } from "@/lib/db";
import { tr, trText } from "@/lib/i18n";

interface Listing { id: string; seller_id: string; title: string; description: string; price: number; currency: string; category: string; location: string; image_url: string | null; status: string }
const CATEGORIES = ["Vehicles", "Property", "Electronics", "Fashion", tr("Home & garden"), "Services", "Other"];

export default function Marketplace() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<Listing[]>([]);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [open, setOpen] = useState(openedForNew);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ title: "", description: "", price: "", currency: "KES", category: "Other", location: "" });

  const load = useCallback(async () => {
    const { data } = await db.from("marketplace_listings").select("*").order("created_at", { ascending: false }).limit(100);
    setItems((data ?? []) as Listing[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to sell"));
    const price = Number(form.price);
    if (form.title.trim().length < 2 || !Number.isFinite(price) || price < 0) return toast.error(tr("Add a title and a valid price"));
    setSaving(true);
    try {
      const image_url = file ? await uploadMedia(user.id, file, file.name.split(".").pop() || "jpg") : null;
      const { error } = await db.from("marketplace_listings").insert({ ...form, title: form.title.trim(), price, image_url, seller_id: user.id });
      if (error) throw error;
      setOpen(false); setFile(null); setForm({ title: "", description: "", price: "", currency: "KES", category: "Other", location: "" });
      toast.success(tr("Listing published")); void load();
    } catch (error) { toast.error(errMessage(error)); } finally { setSaving(false); }
  };

  const setStatus = async (id: string, status: string) => { await db.from("marketplace_listings").update({ status }).eq("id", id); setSelected(null); void load(); };
  const remove = async (id: string) => {
    try { await deleteMyContent("listing", id); } catch (error) { toast.error(errMessage(error)); return; }
    setSelected(null); void load();
  };

  const shown = items.filter((i) => (cat === "All" || i.category === cat) && (`${i.title} ${i.description}`).toLowerCase().includes(q.toLowerCase()));
  return (
    <PageLayout title={tr("Marketplace")} subtitle={tr("Buy and sell with people near you")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Sell")}</Button>}>
      <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder={tr("Search Marketplace")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {["All", ...CATEGORIES].map((c) => <Button key={c} size="sm" variant={cat === c ? "default" : "secondary"} className="shrink-0" onClick={() => setCat(c)}>{trText(c)}</Button>)}
      </div>
      {shown.length === 0 && <Empty>{tr("Nothing listed yet.")}</Empty>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {shown.map((i) => (
          <Card key={i.id} className="cursor-pointer overflow-hidden" onClick={() => setSelected(i)}>
            <div className="aspect-square bg-white/5">{i.image_url && <ProtectedImage src={i.image_url} bucket="posts" alt={i.title} className="h-full w-full object-cover" />}</div>
            <div className="p-2">
              <p className="font-semibold">{i.price === 0 ? tr("Free") : `${i.currency} ${Number(i.price).toLocaleString()}`}{i.status === "sold" && <span className="ml-2 rounded bg-red-500/30 px-1 text-xs">{tr("Sold")}</span>}</p>
              <p className="truncate text-sm">{i.title}</p>
              {i.location && <p className="flex items-center gap-1 truncate text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{i.location}</p>}
            </div>
          </Card>
        ))}
      </div>
      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent>
          {selected && (<>
            <DialogHeader><DialogTitle>{selected.title}</DialogTitle></DialogHeader>
            {selected.image_url && <ProtectedImage src={selected.image_url} bucket="posts" alt={selected.title} className="max-h-72 w-full rounded-lg object-cover" />}
            <p className="text-lg font-bold">{selected.price === 0 ? tr("Free") : `${selected.currency} ${Number(selected.price).toLocaleString()}`}</p>
            <p className="text-sm text-muted-foreground">{trText(selected.category)}{selected.location && ` · ${selected.location}`}</p>
            <p className="whitespace-pre-wrap text-sm">{selected.description}</p>
            {selected.seller_id === user?.id ? (
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void setStatus(selected.id, selected.status === "sold" ? "active" : "sold")}>{selected.status === "sold" ? tr("Mark available") : tr("Mark as sold")}</Button>
                <Button variant="ghost" className="text-destructive" onClick={() => void remove(selected.id)}>{tr("Delete")}</Button>
              </div>
            ) : <Button onClick={() => navigate(`/messages?with=${selected.seller_id}`)}>{tr("Message seller")}</Button>}
            <ReportButton type="listing" id={selected.id} ownerId={selected.seller_id} />
          </>)}
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Create listing")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input type="file" accept="image/*" aria-label={tr("Photo")} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Input placeholder={tr("Title")} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <div className="flex gap-2">
              <Input className="w-24" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} aria-label={tr("Currency")} />
              <Input type="number" min={0} placeholder={tr("Price (0 = free)")} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </div>
            <select aria-label={tr("Category")} className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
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
