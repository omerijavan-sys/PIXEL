import { Home, Search, UserRound, Plus, Radio } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

export const BottomNav = () => {
  const location = useLocation();
  const { user } = useAuth();

  const navItems = [
    { to: "/home", icon: Home, label: "Home" },
    { to: "/explore", icon: Search, label: "Explore" },
    { to: "/create", icon: Plus, label: "Create", create: true },
    { to: "/live", icon: Radio, label: "Live" },
    { to: user ? `/profile/${user.id}` : "/auth", icon: UserRound, label: "Profile" },
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-[#0D0D12]/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Bottom navigation">
      <div className="mx-auto flex h-16 max-w-lg items-center justify-around px-2">
        {navItems.map(({ to, icon: Icon, label, create }) => {
          const active = location.pathname === to || (label === "Profile" && location.pathname.startsWith("/profile/"));
          return (
            <Link
              key={label}
              to={to}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-14 flex-col items-center justify-center gap-1 ${create ? "text-white" : active ? "text-fuchsia-300" : "text-zinc-400"}`}
            >
              <span className={`flex h-9 w-10 items-center justify-center rounded-xl ${create ? "bg-gradient-to-br from-fuchsia-500 via-rose-500 to-amber-400 shadow-[0_0_18px_rgba(217,70,239,0.35)]" : active ? "bg-fuchsia-500/10" : ""}`}>
                <Icon className={`h-5 w-5 ${create ? "h-6 w-6" : ""}`} />
              </span>
              <span className="text-[10px]">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
