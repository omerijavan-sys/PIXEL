import { IS_PLAY } from "@/lib/play";
import { useNavigate } from "react-router-dom";
import {
  BarChart3, Calendar, Camera, CircleDot, Clapperboard, HandHeart, Image as ImageIcon, PenSquare, Radio, Store, Users,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { tr } from "@/lib/i18n";

const OPTIONS = [
  { label: tr("Post"), hint: tr("Share an update"), to: "/create", icon: PenSquare, color: "bg-blue-500" },
  { label: tr("Photo/video"), hint: tr("Pick from your gallery"), to: "/create?pick=1", icon: ImageIcon, color: "bg-green-500" },
  { label: tr("Story"), hint: tr("Gone in 24 hours"), to: "/home?stories=create", icon: CircleDot, color: "bg-fuchsia-500" },
  { label: tr("Reel"), hint: tr("Short vertical video"), to: "/reels/dashboard", icon: Clapperboard, color: "bg-pink-500" },
  { label: tr("Live video"), hint: tr("Go live now"), to: "/live", icon: Radio, color: "bg-red-500" },
  { label: tr("Camera"), hint: tr("Take a photo"), to: "/camera", icon: Camera, color: "bg-zinc-600" },
  { label: tr("Poll"), hint: tr("Ask your friends"), to: "/create?poll=1", icon: BarChart3, color: "bg-amber-500" },
  { label: tr("Event"), hint: tr("Plan something"), to: "/events?new=1", icon: Calendar, color: "bg-red-400" },
  { label: tr("Group"), hint: tr("Start a community"), to: "/groups?new=1", icon: Users, color: "bg-sky-500" },
  { label: tr("Sell"), hint: tr("List on Marketplace"), to: "/marketplace?new=1", icon: Store, color: "bg-teal-500" },
  ...(IS_PLAY ? [] : [{ label: tr("Fundraiser"), hint: tr("Raise money"), to: "/fundraisers?new=1", icon: HandHeart, color: "bg-violet-500" }]),
];

/** What the + button offers: every kind of thing you can make in PIXEL. */
export function CreateSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <SheetHeader className="text-start">
          <SheetTitle>{tr("Create")}</SheetTitle>
          <SheetDescription>{tr("What would you like to share?")}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {OPTIONS.map(({ label, hint, to, icon: Icon, color }) => (
            <button key={label} type="button" onClick={() => { onOpenChange(false); navigate(to); }}
              className="flex items-center gap-3 rounded-xl border border-border p-3 text-start transition-colors hover:bg-muted">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${color}`}><Icon className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block truncate text-xs text-muted-foreground">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
