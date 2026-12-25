import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { BottomNav } from "@/components/BottomNav";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { ADMIN_SECTIONS, atLeast, type TeamRole } from "@/lib/admin";
import { db } from "@/lib/db";

/** The frame around every admin page. The database checks the role again on every call; this only decides what to show. */
export function AdminLayout({ title, subtitle, needs = "moderator", children }: {
  title: string; subtitle?: ReactNode; needs?: TeamRole; children: (role: TeamRole) => ReactNode;
}) {
  const { user, loading } = useAuth();
  const [role, setRole] = useState<TeamRole | null | undefined>();

  useEffect(() => {
    if (loading) return;
    if (!user) { setRole(null); return; }
    let active = true;
    void db.rpc("my_team_role").then(({ data, error }) => {
      if (error) console.error("[admin] Could not check the role", error);
      if (active) setRole((data as TeamRole | null) ?? null);
    });
    return () => { active = false; };
  }, [loading, user]);

  // On a phone the later sections start off-screen.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && current) nav.current.scrollLeft = current.offsetLeft - (nav.current.clientWidth - current.clientWidth) / 2;
  }, [role]);

  return (
    <div className="relative z-10 min-h-screen pb-24">
      <Header />
      <main dir="ltr" lang="en" className="container mx-auto max-w-3xl px-4 py-6">
        <div className="mb-4 flex items-center gap-3">
          <Button asChild size="icon" variant="ghost"><Link to="/settings" aria-label="Back to settings"><ArrowLeft className="h-5 w-5" /></Link></Button>
          <div>
            <h1 className="text-2xl font-bold">{title}</h1>
            {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        {role && (
          <nav ref={nav} aria-label="Admin" className="relative -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide">
            {ADMIN_SECTIONS.filter((section) => atLeast(role, section.needs)).map(({ to, label }) => (
              <NavLink key={to} to={to} end className={({ isActive }) =>
                `shrink-0 rounded-full px-4 py-2 text-sm font-medium ${isActive ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{label}</NavLink>
            ))}
          </nav>
        )}
        {role === undefined ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div>
        ) : role && atLeast(role, needs) ? children(role) : (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="font-medium">{role ? "Your role doesn't include this page" : "Admin access required"}</p>
            <p className="mt-1 text-sm text-muted-foreground">Only the PIXEL team can open this. An owner can change your role.</p>
          </Card>
        )}
      </main>
      <BottomNav />
    </div>
  );
}
