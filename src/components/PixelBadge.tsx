import { useId } from "react";
import { usePixelBadge } from "@/hooks/usePixelBadge";
import { planName, type PlanId } from "@/lib/plans";
import { tr } from "@/lib/i18n";

const polygon = (corners: number, outer: number, inner = outer, turn = -90) => Array.from({ length: corners }, (_, i) => {
  const r = i % 2 ? inner : outer;
  const a = ((turn + (360 / corners) * i) * Math.PI) / 180;
  return `${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
const SCALLOP = polygon(24, 9.8, 8.9);

type Stops = [offset: number, colour: string][];
/** `rim` is the metal edge, with a band of light across it; `face` is the dark middle the symbol sits on. */
const METAL: Record<PlanId, { rim: Stops; face: Stops }> = {
  spark: { rim: [[0, "#FFFFFF"], [0.45, "#94A3B8"], [0.55, "#E2E8F0"], [1, "#64748B"]], face: [[0, "#475569"], [1, "#0F172A"]] },
  nova: { rim: [[0, "#F5D0FE"], [0.45, "#A855F7"], [0.55, "#E9D5FF"], [1, "#6D28D9"]], face: [[0, "#8B2CF5"], [1, "#3B0A86"]] },
  eclipse: { rim: [[0, "#FFF3C4"], [0.4, "#D4A017"], [0.55, "#FFE9A3"], [1, "#9A6700"]], face: [[0, "#3A2F14"], [0.5, "#0C0A09"], [1, "#000000"]] },
};
const VERIFIED: Stops = [[0, "#38BDF8"], [1, "#2563EB"]];

const Gradient = ({ id, stops }: { id: string; stops: Stops }) => (
  <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="3" y1="1" x2="21" y2="23">{stops.map(([offset, colour]) => <stop key={offset} offset={offset} stopColor={colour} />)}</linearGradient>
);
const Plate = ({ points, fill, round }: { points: string; fill: string; round: number }) => <polygon points={points} fill={fill} stroke={fill} strokeWidth={round} strokeLinejoin="round" />;

/** Each badge has its own shape and symbol as well as its own colour, so they can be told apart without seeing colour. */
export function BadgeIcon({ kind, className }: { kind: PlanId | "verified"; className: string }) {
  const id = `badge-${useId().replace(/\W/g, "")}`;
  const rim = `url(#${id})`;
  const face = `url(#${id}-face)`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <Gradient id={id} stops={kind === "verified" ? VERIFIED : METAL[kind].rim} />
      {kind !== "verified" && <Gradient id={`${id}-face`} stops={METAL[kind].face} />}
      {kind === "verified" && <>
        <Plate points={SCALLOP} fill={rim} round={2.8} />
        <path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </>}
      {kind === "spark" && <>
        <Plate points={polygon(6, 9.6)} fill={rim} round={3.4} />
        <Plate points={polygon(6, 8.2)} fill={face} round={2.6} />
        <path d="M13.6 4.9 7.3 13.1h4l-1 6 6.4-8.4h-4.1z" fill="#F8FAFC" />
      </>}
      {kind === "nova" && <>
        <Plate points={polygon(8, 9.7, 9.7, -67.5)} fill={rim} round={3.2} />
        <Plate points={polygon(8, 8.4, 8.4, -67.5)} fill={face} round={2.4} />
        <path d="M12 4.6c.8 4.6 2.8 6.6 7.4 7.4-4.6.8-6.6 2.8-7.4 7.4-.8-4.6-2.8-6.6-7.4-7.4 4.6-.8 6.6-2.8 7.4-7.4z" fill="#fff" />
      </>}
      {kind === "eclipse" && <>
        <circle cx="12" cy="12" r="11.4" fill={rim} />
        <circle cx="12" cy="12" r="9.5" fill={face} />
        <circle cx="11.8" cy="12.2" r="6.9" fill={rim} />
        <circle cx="10.9" cy="13.1" r="5.2" fill="#050505" />
        <path d="M16 3.4c.5 3 1.6 4.1 4.6 4.6-3 .5-4.1 1.6-4.6 4.6-.5-3-1.6-4.1-4.6-4.6 3-.5 4.1-1.6 4.6-4.6z" fill="#FFFBEB" />
      </>}
    </svg>
  );
}

/** What shows next to a name: Verified if PIXEL checked who they are, and the badge of their plan. */
export function PixelBadge({ userId, className = "h-4 w-4" }: { userId: string | null | undefined; className?: string }) {
  const badge = usePixelBadge(userId);
  if (!badge) return null;
  const show = (kind: PlanId | "verified", label: string) => (
    <span key={kind} title={label} aria-label={label} role="img" className="inline-flex shrink-0"><BadgeIcon kind={kind} className={className} /></span>
  );
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 align-middle">
      {badge.verified && show("verified", tr("Verified"))}
      {badge.plan && show(badge.plan, tr("{planName} member", { planName: planName(badge.plan) }))}
    </span>
  );
}
