import { useCallback, useEffect, useState } from "react";
import { Briefcase, MapPin, Plus } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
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
import { tr, trText } from "@/lib/i18n";

interface Job { id: string; poster_id: string; title: string; company: string; location: string; job_type: string; description: string; apply_url: string | null; created_at: string }
const TYPES = ["Full-time", "Part-time", "Contract", "Internship", "Remote"];

export default function Jobs() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: "", company: "", location: "", job_type: "Full-time", description: "", apply_url: "" });

  const load = useCallback(async () => {
    const { data } = await db.from("job_listings").select("*").order("created_at", { ascending: false }).limit(100);
    setJobs((data ?? []) as Job[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!user) return toast.info(tr("Sign in to post a job"));
    if (form.title.trim().length < 2 || !form.company.trim()) return toast.error(tr("Add a job title and company"));
    const url = form.apply_url.trim();
    if (url && !/^https?:\/\//i.test(url)) return toast.error(tr("Application link must start with http:// or https://"));
    const { error } = await db.from("job_listings").insert({ ...form, apply_url: url || null, poster_id: user.id });
    if (error) return toast.error(errMessage(error));
    setOpen(false); toast.success(tr("Job posted")); void load();
  };

  const shown = jobs.filter((j) => `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <PageLayout title={tr("Jobs")} subtitle={tr("Find work or hire people")}
      action={<Button onClick={() => setOpen(true)} className="gap-1"><Plus className="h-4 w-4" /> {tr("Post a job")}</Button>}>
      <Input placeholder={tr("Search jobs, companies or places")} value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 && <Empty>{tr("No jobs yet.")}</Empty>}
      {shown.map((j) => (
        <Card key={j.id} className="space-y-1 p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Briefcase className="h-4 w-4" />{j.title}</h2>
          <p className="text-sm">{j.company} · <span className="text-muted-foreground">{trText(j.job_type)}</span></p>
          {j.location && <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{j.location}</p>}
          {j.description && <p className="line-clamp-4 whitespace-pre-wrap text-sm">{j.description}</p>}
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(j.created_at), { addSuffix: true })}</span>
            <div className="flex items-center gap-2">
              <ReportButton type="job" id={j.id} ownerId={j.poster_id} />
              {j.apply_url && <Button size="sm" asChild><a href={j.apply_url} target="_blank" rel="noopener noreferrer">{tr("Apply")}</a></Button>}
              {j.poster_id === user?.id && <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await db.from("job_listings").delete().eq("id", j.id); void load(); }}>{tr("Delete")}</Button>}
            </div>
          </div>
        </Card>
      ))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Post a job")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder={tr("Job title")} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input placeholder={tr("Company")} maxLength={120} value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            <Input placeholder={tr("Location")} maxLength={120} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <select aria-label={tr("Job type")} className="w-full rounded-md border border-white/15 bg-transparent p-2 text-sm" value={form.job_type} onChange={(e) => setForm({ ...form, job_type: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t} className="text-black">{trText(t)}</option>)}
            </select>
            <Textarea placeholder={tr("Description")} maxLength={5000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <Input placeholder={tr("Application link (https://…)")} value={form.apply_url} onChange={(e) => setForm({ ...form, apply_url: e.target.value })} />
            <Button className="w-full" onClick={() => void create()}>{tr("Post job")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
