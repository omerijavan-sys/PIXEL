import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { PageLayout } from "@/components/PageLayout";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { monthName, stageOf } from "@/lib/aura";
import { db } from "@/lib/db";
import { drawRecap, recapLine, recapNumbers, type Recap } from "@/lib/recap-picture";
import { tr, trRich } from "@/lib/i18n";

const AuraRecap = () => {
  const { month = "" } = useParams();
  const { user } = useAuth();
  const [recap, setRecap] = useState<Recap | null>();
  const [picture, setPicture] = useState<{ url: string; file: File } | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let url = "";
    setRecap(undefined);
    setPicture(null);
    void (async () => {
      const [{ data, error }, { data: me }] = await Promise.all([
        /^\d{4}-\d{2}-\d{2}$/.test(month) ? db.rpc("my_recap", { _month: month }) : { data: null, error: null },
        db.from("profiles").select("username").eq("id", user.id).maybeSingle(),
      ]);
      if (error) console.error("[recap] Could not load the recap", error);
      if (!active) return;
      setRecap(data ?? null);
      if (!data) return;
      const blob = await drawRecap(data, me?.username ?? "me");
      if (!active) return;
      url = URL.createObjectURL(blob);
      setPicture({ url, file: new File([blob], `pixel-${month.slice(0, 7)}.png`, { type: "image/png" }) });
    })().catch((error) => console.error("[recap] Could not draw the picture", error));
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [user, month]);

  const share = async () => {
    if (!picture) return;
    try {
      if (navigator.canShare?.({ files: [picture.file] })) return await navigator.share({ files: [picture.file] });
      const link = document.createElement("a");
      link.href = picture.url;
      link.download = picture.file.name;
      link.click();
      toast.success(tr("Picture saved"));
    } catch (error) {
      if ((error as Error).name !== "AbortError") toast.error(tr("Couldn't share it. Take a screenshot instead."));
    }
  };
  // The Android app's web view can neither share nor save a file, so there the picture is for a screenshot.
  const inApp = Capacitor.isNativePlatform();

  return (
    <PageLayout title={recap ? tr("Your {monthName}", { monthName: monthName(recap.month) }) : tr("Your month")} subtitle={recap && !recap.done ? tr("So far. The full recap is ready on the 1st.") : undefined}>
      {recap === undefined && <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label={tr("Loading")} /></div>}
      {recap === null && <Card className="space-y-3 p-8 text-center"><p>{tr("There's no recap to show for this month.")}</p><Button asChild variant="secondary"><Link to="/aura">{tr("Back to Aura")}</Link></Button></Card>}
      {recap && (
        <div className="mx-auto max-w-sm space-y-4">
          {picture ? <img src={picture.url} width={1080} height={1920} className="h-auto w-full rounded-3xl border border-white/10"
            alt={`${stageOf(recap.stage).name}. ${recapLine(recap)}. ${recapNumbers(recap).map((n) => n.join(" ")).join(", ")}.`} />
            : <div className="aspect-[9/16] w-full animate-pulse rounded-3xl bg-white/5" />}
          {inApp ? <p className="text-center text-sm text-muted-foreground">{tr("Take a screenshot to share it.")}</p>
            : <Button className="w-full" disabled={!picture} onClick={() => void share()}><Share2 className="me-2 h-4 w-4" />{tr("Share")}</Button>}
          {recap.done && !!recap.tokens && <p className="text-center text-sm">{trRich("You got <b>{tokens} tokens</b>. <shop>Go to the shop</shop>", { b: (t) => <b>{t}</b>, shop: (t) => <Link to="/aura/shop" className="text-primary underline">{t}</Link> }, { tokens: recap.tokens })}</p>}
          {recap.supporters.length > 0 && (
            <Card className="p-4">
              <h2 className="font-semibold">{tr("Who lifted you most")}</h2>
              <p className="mb-2 text-xs text-muted-foreground">{tr("Only you see this. It isn't in the picture.")}</p>
              <ul className="space-y-2">{recap.supporters.map((person) => (
                <li key={person.id}><Link to={`/profile/${person.id}`} className="flex items-center gap-3 text-sm font-medium">
                  <Avatar className="h-9 w-9"><AvatarImage src={person.avatar_url ?? undefined} alt="" className="object-cover" /><AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback></Avatar>{person.username}
                </Link></li>
              ))}</ul>
            </Card>
          )}
          {recap.posts > 0 && <p className="text-center text-sm text-muted-foreground">{recap.posts === 1 ? tr("You shared {posts} post or reel.", { posts: recap.posts }) : tr("You shared {posts} posts and reels.", { posts: recap.posts })}</p>}
        </div>
      )}
    </PageLayout>
  );
};

export default AuraRecap;
