import { Clapperboard, Home, Plus, UserRound, Users } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { CreateSheet } from "@/components/CreateSheet";
import { useAuth } from "@/contexts/AuthContext";
import { tr } from "@/lib/i18n";

export const BottomNav = () => {
  const location = useLocation();
  const { user } = useAuth();
  const path = location.pathname;
  const [createOpen, setCreateOpen] = useState(false);

  const navItems = [
    { to: "/home", icon: Home, label: tr("Home"), active: path === "/home" },
    { to: "/friends", icon: Users, label: tr("Friends"), active: path === "/friends" || path === "/people" },
    { to: user ? "/create" : "/auth", icon: Plus, label: tr("Create"), active: path === "/create", create: true },
    { to: "/reels", icon: Clapperboard, label: tr("Reels"), active: path.startsWith("/reels") },
    { to: user ? `/profile/${user.id}` : "/auth", icon: UserRound, label: tr("Profile"), active: path.startsWith("/profile") },
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label={tr("Bottom navigation")}>
      <div className="mx-auto flex h-14 max-w-lg items-center justify-around px-2">
        {navItems.map(({ to, icon: Icon, label, active, create }) => {
          const className = `flex min-w-14 flex-col items-center justify-center gap-0.5 ${active || create ? "text-primary" : "text-muted-foreground"}`;
          const body = (
            <>
              <span className={`flex h-8 w-10 items-center justify-center rounded-full ${create ? "bg-primary text-primary-foreground" : ""}`}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-[10px]">{label}</span>
            </>
          );
          return create && user ? (
            <button key={label} type="button" aria-label={label} aria-haspopup="dialog" onClick={() => setCreateOpen(true)} className={className}>{body}</button>
          ) : (
            <Link key={label} to={to} aria-label={label} aria-current={active ? "page" : undefined} className={className}>{body}</Link>
          );
        })}
      </div>
      <CreateSheet open={createOpen} onOpenChange={setCreateOpen} />
    </nav>
  );
};
