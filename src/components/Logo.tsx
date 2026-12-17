import pixelLogo from "@/assets/pixel-logo.webp";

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
      <span className="text-2xl font-bold bg-gradient-to-r from-primary via-accent to-[hsl(25,95%,53%)] bg-clip-text text-transparent">
        PIXEL
      </span>
    </div>
  );
};
