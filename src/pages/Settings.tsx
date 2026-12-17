import { useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { LogOut, User, Shield, Bell, Palette, Info, Download, Music, Bookmark, BadgeCheck, UsersRound, Users, Home as HomeIcon, Search, Radio, UserPlus, CalendarDays, Store, Flag, Briefcase, HeartHandshake, PlayCircle, Cake, Images, Link2, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PushSettings } from "@/components/PushSettings";
import { disablePush } from "@/lib/push";

const Settings = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    // Stop this device getting the account's pushes before the session ends.
    await disablePush().catch(() => undefined);
    await supabase.auth.signOut();
    toast.success("Logged out successfully");
    navigate("/auth");
  };

  const menuItems: { icon: LucideIcon; label: string; onClick?: () => void; href?: string }[] = [
    { icon: HomeIcon, label: "Home", onClick: () => navigate("/home") },
    { icon: Search, label: "Explore", onClick: () => navigate("/explore") },
    { icon: Radio, label: "Live", onClick: () => navigate("/live") },
    { icon: UserPlus, label: "Find people", onClick: () => navigate("/people") },
    { icon: User, label: "Edit Profile", onClick: () => navigate(`/profile/${user?.id}`) },
    { icon: Bell, label: "Notifications", onClick: () => navigate("/notifications") },
    { icon: Palette, label: "Appearance", onClick: () => navigate("/settings/appearance") },
    { icon: Shield, label: "Privacy & Security", onClick: () => navigate("/settings/privacy") },
    { icon: Bookmark, label: "Saved Posts", onClick: () => navigate("/saved") },
    { icon: CalendarDays, label: "Events", onClick: () => navigate("/events") },
    { icon: Store, label: "Marketplace", onClick: () => navigate("/marketplace") },
    { icon: Flag, label: "Pages", onClick: () => navigate("/pages") },
    { icon: Briefcase, label: "Jobs", onClick: () => navigate("/jobs") },
    { icon: HeartHandshake, label: "Fundraisers", onClick: () => navigate("/fundraisers") },
    { icon: PlayCircle, label: "Watch", onClick: () => navigate("/watch") },
    { icon: Cake, label: "Birthdays & memories", onClick: () => navigate("/birthdays") },
    { icon: Images, label: "Photo albums", onClick: () => navigate("/albums") },
    { icon: Users, label: "Friends", onClick: () => navigate("/friends") },
    { icon: UsersRound, label: "Community Groups", onClick: () => navigate("/groups") },
    { icon: BadgeCheck, label: "PIXEL Premium", onClick: () => navigate("/premium") },
    { icon: Link2, label: "Accounts Center", onClick: () => navigate("/accounts") },
    { icon: BarChart3, label: "Insights", onClick: () => navigate("/insights") },
    { icon: Music, label: "Music Hub", onClick: () => navigate("/music") },
    { icon: Download, label: "Download APK", href: "https://github.com/omerijavan-sys/PIXEL/releases/download/pixel-android-latest/PIXEL.apk" },
    { icon: Info, label: "About PIXEL", onClick: () => toast.info("PIXEL v1.0 — Sponsored by JAVA PRIME & JP7 ULTRA") },
  ];

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-6 max-w-lg">
        <h1 className="text-2xl font-bold mb-6">Settings</h1>

        <PushSettings />

        <Card className="mb-6">
          <CardContent className="p-0">
            {menuItems.map(({ icon: Icon, label, onClick, href }, i) => {
              const className = `w-full flex items-center gap-4 px-4 py-4 text-left hover:bg-accent transition-colors ${
                i < menuItems.length - 1 ? "border-b border-border" : ""
              }`;
              const content = (
                <>
                  <Icon className="h-5 w-5 text-muted-foreground" />
                  <span className="text-sm font-medium">{label}</span>
                </>
              );

              return href ? (
                <a key={label} href={href} className={className} aria-label="Download PIXEL Android APK">
                  {content}
                </a>
              ) : (
                <button key={label} onClick={onClick} className={className}>
                  {content}
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Button
          variant="destructive"
          className="w-full"
          onClick={handleLogout}
        >
          <LogOut className="h-4 w-4 mr-2" />
          Log Out
        </Button>

        <p className="text-center text-xs text-muted-foreground mt-6">
          Sponsored by <span className="font-semibold">JAVA PRIME</span> & <span className="font-semibold">JP7 ULTRA</span>
        </p>
      </main>
      <BottomNav />
    </div>
  );
};

export default Settings;
