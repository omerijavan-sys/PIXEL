import { openedForNew } from "@/lib/open-on-arrival";
import { useCallback, useEffect, useState } from "react";
import { HeartHandshake, Plus } from "lucide-react";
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
import { tr } from "@/lib/i18n";

interface Fundraiser { id: string; organizer_id: string; title: string; story: string; goal: number; currency: string; payment_info: string }
interface Pledge { fundraiser_id: string; user_id: string; amount: number }

export default function Fundraisers() {
  const { user } = useAuth();
  const [items, setItems] = useState<Fundraiser[]>([]);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [open, setOpen] = useState(openedForNew);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ title: "", story: "", goal: "", currency: "KES", payment_info: "" });

  const load = useCallback(async () => {
    const [{ data: f }, { data: p }] = await Promise.all([
      db.from("fundraisers").select("*").order("created_at", { ascending: false }).limit(100),
      db.from("fundraiser_pledges").select("fundraiser_id, user_id, amount"),
    ]);
    setItems((f ?? []) as Fundraiser[]); setPledges((p ?? []) as Pledge[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to start a fundraiser"));
    const goal = Number(form.goal);
    if (form.title.trim().length < 2 || !(goal > 0)) return toast.error(tr("Add a title and a goal amount"));
    const { error } = await db.from("fundraisers").insert({ ...form, goal, organizer_id: user.id });
    if (error) return toast.error(errMessage(error));
    setOpen(false); toast.success(tr("Fundraiser started")); void load();
  };
  const pledge = async (f: Fundraiser) => {
    if (!user) return toast.info(tr("Sign in to pledge"));
    const amount = Number(amounts[f.id]);
    if (!(amount > 0)) return toast.error(tr("Enter an amount"));
    const { error } = await db.from("fundraiser_pledges").insert({ fundraiser_id: f.id, user_id: user.id, amount });
    if (error) return toast.error(errMessage(error));
    setAmounts({ ...amounts, [f.id]: "" }); toast.success(tr("Pledge recorded — send your gift using the organizer's payment details")); void load();
  };

  return (
    <PageLayout title={tr("Fundraisers")} subtitle={tr("Rally people around a cause. Pledges are promises; PIXEL doesn't move money.")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Start##button")}</Button>}>
      {items.length === 0 && <Empty>{tr("No fundraisers yet.")}</Empty>}
      {items.map((f) => {
        const mine = pledges.filter((p) => p.fundraiser_id === f.id);
        const raised = mine.reduce((sum, p) => sum + Number(p.amount), 0);
        const pct = Math.min(100, Math.round((raised / Number(f.goal)) * 100));
        return (
          <Card key={f.id} className="space-y-2 p-4">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><HeartHandshake className="h-4 w-4" />{f.title}</h2>
            {f.story && <p className="whitespace-pre-wrap text-sm">{f.story}</p>}
            <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-gradient-to-r from-fuchsia-500 to-amber-400" style={{ width: `${pct}%` }} /></div>
            <p className="text-sm">{mine.length === 1 ? tr("{currency} {raised} pledged of {Number} · {count} supporter", { currency: f.currency, raised: raised.toLocaleString(), Number: Number(f.goal).toLocaleString(), count: mine.length }) : tr("{currency} {raised} pledged of {Number} · {count} supporters", { currency: f.currency, raised: raised.toLocaleString(), Number: Number(f.goal).toLocaleString(), count: mine.length })}</p>
            {f.payment_info && <p className="rounded bg-white/5 p-2 text-xs">{tr("How to give: {payment_info}", { payment_info: f.payment_info })}</p>}
            <div className="flex gap-2">
              <Input type="number" min={1} placeholder={tr("Amount")} value={amounts[f.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [f.id]: e.target.value })} />
              <Button onClick={() => void pledge(f)}>{tr("Pledge")}</Button>
              {f.organizer_id === user?.id && <Button variant="ghost" className="text-destructive" onClick={async () => { await db.from("fundraisers").delete().eq("id", f.id); void load(); }}>{tr("Delete")}</Button>}
            </div>
            <ReportButton type="fundraiser" id={f.id} ownerId={f.organizer_id} />
          </Card>
        );
      })}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Start a fundraiser")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder={tr("Title")} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Textarea placeholder={tr("Your story")} maxLength={5000} value={form.story} onChange={(e) => setForm({ ...form, story: e.target.value })} />
            <div className="flex gap-2">
              <Input className="w-24" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} aria-label={tr("Currency")} />
              <Input type="number" min={1} placeholder={tr("Goal")} value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} />
            </div>
            <Input placeholder={tr("How people can give (e.g. M-Pesa number)")} maxLength={500} value={form.payment_info} onChange={(e) => setForm({ ...form, payment_info: e.target.value })} />
            <Button className="w-full" onClick={() => void create()}>{tr("Start fundraiser")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
