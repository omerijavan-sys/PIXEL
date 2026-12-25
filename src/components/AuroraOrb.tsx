import { useId } from "react";

export type AuroraState = "idle" | "listening" | "thinking" | "speaking";

// fixed crystal sparkles (angle in degrees, distance from centre 0-1, size, twinkle delay)
const CRYSTALS = [
  [10, .62, 1, 0], [48, .35, .7, .9], [85, .78, .8, 1.7], [122, .5, 1.1, .4], [160, .7, .7, 2.2], [198, .28, .9, 1.3],
  [236, .66, 1.2, .2], [270, .45, .7, 2.6], [305, .8, .9, 1.1], [340, .38, .8, 1.9], [20, .2, .6, 2.9], [250, .88, .6, .6],
] as const;

/**
 * Aurora's orb: the glass sphere artwork (blue rim, purple plasma, circuit rings). The plasma slowly spins inside a
 * fixed glass rim, with a smoky glow behind it. `level` (0-1) makes it swell with the voice; `state` changes its energy.
 */
export const AuroraOrb = ({ size = 180, level = 0, state = "idle", children }: { size?: number; level?: number; state?: AuroraState; children?: React.ReactNode }) => {
  const uid = useId().replace(/:/g, "");
  const boost = 1 + Math.min(1, level) * 0.14 + (state === "speaking" ? 0.04 : 0);
  const speed = state === "thinking" ? 0.35 : state === "listening" ? 0.75 : state === "speaking" ? 0.6 : 1;
  const small = size < 90;
  // artwork spans 1.06x the sphere radius, so scale the image box to keep the sphere at `size`
  const art = size * 1.06;
  const img: React.CSSProperties = { position: "absolute", left: (size - art) / 2, top: (size - art) / 2, width: art, height: art, pointerEvents: "none", userSelect: "none" };
  return (
    <div style={{ width: size, height: size, position: "relative" }} aria-hidden={children ? undefined : true}>
      <style>{`
        @keyframes aurora-spin-${uid} { to { transform: rotate(360deg); } }
        @keyframes aurora-breathe-${uid} { 0%,100% { opacity: .65; transform: scale(1) } 50% { opacity: 1; transform: scale(1.07) } }
        @keyframes aurora-spin-rev-${uid} { to { transform: rotate(-360deg); } }
        @keyframes aurora-twinkle-${uid} { 0%,100% { opacity: .15; transform: scale(.5) rotate(0deg) } 50% { opacity: 1; transform: scale(1.15) rotate(45deg) } }
      `}</style>
      <div className={`aurora-anim-${uid}`} style={{ position: "absolute", inset: 0, transform: `scale(${boost})`, transition: "transform .12s ease-out" }}>
        <div style={{ position: "absolute", inset: "-26%", borderRadius: "50%", background: "radial-gradient(circle, rgba(124,58,237,.5) 0%, rgba(59,130,246,.3) 45%, transparent 70%)", filter: `blur(${small ? 8 : 22}px)`, animation: `aurora-breathe-${uid} ${3.4 * speed}s ease-in-out infinite` }} />
        <img src={`${import.meta.env.BASE_URL}aurora/orb-core.webp`} alt="" draggable={false} style={{ ...img, borderRadius: "50%", animation: `aurora-spin-${uid} ${12 * speed}s linear infinite` }} />
        {/* a second, counter-rotating copy so the crystals visibly swirl through each other */}
        <img src={`${import.meta.env.BASE_URL}aurora/orb-core.webp`} alt="" draggable={false} style={{ ...img, borderRadius: "50%", opacity: .45, mixBlendMode: "screen", transform: "scale(.82)", animation: `aurora-spin-rev-${uid} ${17 * speed}s linear infinite` }} />
        {/* glinting crystals orbiting inside the sphere */}
        <div style={{ position: "absolute", inset: size * 0.1, borderRadius: "50%", overflow: "hidden", animation: `aurora-spin-${uid} ${8 * speed}s linear infinite` }}>
          {CRYSTALS.map(([a, d, k, delay], i) => {
            const r = (size * 0.4) * d, x = size * 0.4 + Math.cos((a * Math.PI) / 180) * r, y = size * 0.4 + Math.sin((a * Math.PI) / 180) * r;
            const c = Math.max(4, size * 0.07 * k);
            return (
              <svg key={i} viewBox="0 0 10 10" width={c} height={c} style={{ position: "absolute", left: x - c / 2, top: y - c / 2, filter: "drop-shadow(0 0 3px rgba(196,181,253,.95))", animation: `aurora-twinkle-${uid} ${1.6 + (i % 4) * 0.5}s ease-in-out ${delay}s infinite` }}>
                <path d="M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z" fill={i % 3 === 0 ? "#bfdbfe" : "#f5f3ff"} />
              </svg>
            );
          })}
        </div>
        <img src={`${import.meta.env.BASE_URL}aurora/orb-rim.webp`} alt="" draggable={false} style={img} />
      </div>
      {children && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{children}</div>}
    </div>
  );
};

