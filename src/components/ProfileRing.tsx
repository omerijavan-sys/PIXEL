import type { ReactNode } from "react";
import type { Effect } from "@/lib/plans";

/** The ring around a profile photo: a plain edge, the member's colour, or their plan's effect. */
export function ProfileRing({ accent, effect, children }: { accent?: string | null; effect?: Effect | null; children: ReactNode }) {
  return (
    <div className={`profile-ring ${effect ? `profile-ring-${effect}` : ""}`} style={accent ? { ["--ring-colour" as string]: accent } : undefined}>
      <div className="relative rounded-full bg-[#0b0714]">{children}</div>
    </div>
  );
}
