import { useEffect, useRef } from "react";
import { IS_LITE } from "@/lib/lite";
import { useAppearance } from "@/lib/appearance";

/** Lite, and "Reduce motion": the same colours drawn once by CSS, with no animation running behind every screen. */
const StillBackground = () => (
  <div
    aria-hidden="true"
    className="fixed inset-0 z-0 pointer-events-none"
    style={{
      background: "radial-gradient(circle at 30% 25%, hsl(var(--primary) / 0.2), transparent 45%), radial-gradient(circle at 75% 55%, hsl(var(--accent) / 0.15), transparent 50%), hsl(0,0%,5%)",
    }}
  />
);

const AnimatedBackground = () => {
  const { theme } = useAppearance();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId: number;
    let time = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };

    resize();
    window.addEventListener("resize", resize);

    const style = getComputedStyle(document.documentElement);
    const colour = (name: string, fallback: string) => style.getPropertyValue(name).trim().replace(/\s+/g, ", ") || fallback;
    const primary = colour("--primary", "291, 64%, 42%"), accent = colour("--accent", "340, 82%, 52%"), spark = colour("--spark", "25, 95%, 53%");
    const blobs = [
      { x: 0.3, y: 0.3, r: 250, color: primary },
      { x: 0.7, y: 0.5, r: 300, color: accent },
      { x: 0.5, y: 0.8, r: 220, color: spark },
      { x: 0.2, y: 0.7, r: 200, color: theme === "pixel" ? "260, 70%, 50%" : primary },
      { x: 0.8, y: 0.2, r: 260, color: theme === "pixel" ? "310, 60%, 45%" : accent },
    ];

    const animate = () => {
      time += 0.003;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Dark base
      ctx.fillStyle = "hsl(0, 0%, 5%)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      blobs.forEach((blob, i) => {
        const cx = canvas.width * blob.x + Math.sin(time * (0.7 + i * 0.3)) * 120;
        const cy = canvas.height * blob.y + Math.cos(time * (0.5 + i * 0.2)) * 100;
        const r = blob.r + Math.sin(time * (1 + i * 0.4)) * 40;

        const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        gradient.addColorStop(0, `hsla(${blob.color}, 0.4)`);
        gradient.addColorStop(0.5, `hsla(${blob.color}, 0.15)`);
        gradient.addColorStop(1, `hsla(${blob.color}, 0)`);

        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      });

      animationId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener("resize", resize);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-0 pointer-events-none"
      style={{ width: "100vw", height: "100vh" }}
    />
  );
};

export const LiquidBackground = () => (useAppearance().calm || IS_LITE ? <StillBackground /> : <AnimatedBackground />);
