import type { ReactNode } from "react";
import { STAGES, stageOf, type StageId } from "@/lib/aura";

/** A light that burns brighter with every stage. */
export function AuraOrb({ stage, className = "h-10 w-10", children }: { stage: StageId; className?: string; children?: ReactNode }) {
  const { colours } = stageOf(stage);
  const strength = STAGES.findIndex((s) => s.id === stage);
  return (
    <span className={`aura-orb ${className}`} data-strength={strength} aria-hidden={children ? undefined : true}
      style={{ ["--aura-a" as string]: colours[0], ["--aura-b" as string]: colours[1], ["--aura-size" as string]: `${strength * 14}%` }}>
      {children}
    </span>
  );
}
