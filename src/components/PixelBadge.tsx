import { useId } from "react";
import { usePixelBadge } from "@/hooks/usePixelBadge";
import { planName, type PlanId } from "@/lib/plans";

const points = (count: number, outer: number, inner: number) => Array.from({ length: count * 2 }, (_, i) => {
  const r = i % 2 ? inner : outer;
  const a = (Math.PI / count) * i - Math.PI / 2;
  return `${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");
const SCALLOP = points(12, 9.8, 8.9);
const STAR = points(8, 11.5, 7);

const COLOURS: Record<PlanId | "verified", [string, string]> = {
  verified: ["#38BDF8", "#2563EB"], spark: ["#FDE047", "#FB923C"], nova: ["#22D3EE", "#A855F7"], eclipse: ["#FBBF24", "#EC4899"],
};

/** Each badge has its own shape as well as its own colour, so they can be told apart without seeing colour. */
export function BadgeIcon({ kind, className }: { kind: PlanId | "verified"; className: string }) {
  const id = `badge-${useId().replace(/\W/g, "")}`;
  const [from, to] = COLOURS[kind];
  const fill = `url(#${id})`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="3" y1="2" x2="21" y2="22"><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient>
      {kind === "verified" && <>
        <polygon points={SCALLOP} fill={fill} stroke={fill} strokeWidth="2.8" strokeLinejoin="round" />
        <path d="M7.6 12.3l3 3 5.8-6.1" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </>}
      {kind === "spark" && <path d="M12 1.2c1.2 6.2 4.6 9.6 10.8 10.8C16.6 13.2 13.2 16.6 12 22.8 10.8 16.6 7.4 13.2 1.2 12 7.4 10.8 10.8 7.4 12 1.2z" fill={fill} />}
      {kind === "nova" && <><polygon points={STAR} fill={fill} stroke={fill} strokeWidth="1" strokeLinejoin="round" /><circle cx="12" cy="12" r="3" fill="#fff" /></>}
      {kind === "eclipse" && <><circle cx="12" cy="12" r="10.8" fill={fill} /><circle cx="13.6" cy="10.8" r="7.6" fill="#0B0714" /></>}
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
      {badge.verified && show("verified", "Verified")}
      {badge.plan && show(badge.plan, `${planName(badge.plan)} member`)}
    </span>
  );
}
