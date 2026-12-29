import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import pixelIcon from "@/assets/pixel-icon.png";
import { tr } from "@/lib/i18n";
import { useAuth } from "@/contexts/AuthContext";

const Welcome = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [fadeOut, setFadeOut] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setFadeOut(true), 2500);
    const navTimer = setTimeout(() => setShown(true), 3200);
    return () => {
      clearTimeout(timer);
      clearTimeout(navTimer);
    };
  }, []);

  // Signed-in people go straight to their feed. The landing page with Get started is only for
  // people who aren't signed in on this device; Landing itself waits while a saved sign-in reconnects.
  useEffect(() => {
    if (!shown) return;
    if (user) navigate("/home", { replace: true });
    else navigate("/landing", { replace: true });
  }, [shown, user, navigate]);

  return (
    <div
      className={`min-h-screen flex flex-col items-center justify-center bg-[#0D0D12] transition-opacity duration-700 ${
        fadeOut ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="mb-8 animate-pulse rounded-[28%] shadow-[0_0_60px_rgba(126,34,206,0.45)]">
        <img src={pixelIcon} alt={null} className="h-28 w-28 rounded-[28%]" width={112} height={112} />
      </div>

      <h1 className="text-5xl font-extrabold text-white tracking-tight mb-3">
        PIXEL
      </h1>

      <p className="text-white/70 text-lg mb-4">
        {tr("Share Your Moments")}
      </p>

      <p className="text-white/40 text-sm mb-12">
        {tr("Sponsored by")} <span className="text-white/70 font-semibold">JAVA PRIME</span> & <span className="text-white/70 font-semibold">JP7 ULTRA</span>
      </p>

      <div className="absolute bottom-8 text-center">
        <p className="text-white/50 text-sm">{tr("Created by")}</p>
        <p className="text-white font-semibold text-lg tracking-wide">
          {tr("Aurora")}
        </p>
      </div>
    </div>
  );
};

export default Welcome;
