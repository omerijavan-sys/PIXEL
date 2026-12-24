import pixelLogo from "@/assets/pixel-logo.webp";
import { IS_LITE } from "@/lib/lite";

export const Logo = ({ className = "" }: { className?: string }) => {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <img
        src={pixelLogo}
        alt="PIXEL"
        className="h-8 w-8 rounded-lg"
        width={32}
        height={32}
      />
      <div className="relative">
        <span className="text-2xl font-bold bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] bg-clip-text text-transparent">
          PIXEL
        </span>
        {/* Sits under the wordmark so the header keeps its width on small screens. */}
        {IS_LITE && <b className="pointer-events-none absolute -bottom-1.5 right-0 rounded bg-zinc-100 px-1 text-[9px] font-extrabold uppercase leading-[12px] tracking-wider text-zinc-900">Lite</b>}
      </div>
    </div>
  );
};
