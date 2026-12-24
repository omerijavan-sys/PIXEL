import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck, BarChart3, Bell, Bookmark, Briefcase, Cake, CalendarDays, ChevronRight, Download, FileText,
  Flag, Heart, HeartHandshake, Images, Info, Link2, LogOut, Music, Palette, PlayCircle, Radio, Search,
  Shield, ShieldAlert, Store, Trash2, User, UserPlus, Users, UsersRound, Sparkles
} from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { NotificationChoices } from "@/components/NotificationChoices";
import { PushSettings } from "@/components/PushSettings";
import { disablePush } from "@/lib/push";
import { legalLinks } from "@/lib/legal";
import { IS_LITE } from "@/lib/lite";
import { DataSaverSettings } from "@/components/DataSaverSettings";

type SettingsItem = {
  icon: LucideIcon;
  label: string;
  description?: string;
  to?: string;
  href?: string;
  onClick?: () => void;
};
type SettingsSection = { title: string; description?: string; items: SettingsItem[] };

// Lite's signed APK lives in the Prime Store, beside full PIXEL.
const APK_URL = IS_LITE
  ? "https://auroraprime.co.ke/downloads/pixel-lite.apk"
  : "https://github.com/omerijavan-sys/PIXEL/releases/download/pixel-android-latest/PIXEL.apk";

const Settings = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [profile, setProfile] = useState<{ username: string; full_name: string | null; avatar_url: string | null } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      setIsAdmin(false);
      return;
    }
    let active = true;
    void supabase.from("profiles").select("username, full_name, avatar_url").eq("id", user.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) console.error("[settings] Could not load profile", error);
        else if (active) setProfile(data);
      });
    void supabase.rpc("is_admin", { _user_id: user.id }).then(({ data, error }) => {
      if (error) console.error("[settings] Could not check admin access", error);
      else if (active) setIsAdmin(Boolean(data));
    });
    return () => { active = false; };
  }, [user]);

  const handleLogout = async () => {
    // Stop this device getting the account's pushes before the session ends.
    await disablePush().catch(() => undefined);
    await supabase.auth.signOut();
    toast.success("Logged out successfully");
    navigate("/auth");
  };

  const shortcuts: SettingsItem[] = [
    { icon: Users, label: "Friends", to: "/friends" },
    { icon: UsersRound, label: "Groups", to: "/groups" },
    { icon: PlayCircle, label: "Watch", to: "/watch" },
    { icon: Store, label: "Marketplace", to: "/marketplace" },
    { icon: Bookmark, label: "Saved", to: "/saved" },
    { icon: CalendarDays, label: "Events", to: "/events" },
    { icon: Cake, label: "Birthdays & memories", to: "/birthdays" },
    { icon: Flag, label: "Pages", to: "/pages" },
    { icon: Briefcase, label: "Jobs", to: "/jobs" },
    { icon: HeartHandshake, label: "Fundraisers", to: "/fundraisers" },
    { icon: Radio, label: "Live", to: "/live" },
    { icon: Music, label: "Music Hub", to: "/music" },
    { icon: Search, label: "Explore", to: "/explore" },
    { icon: UserPlus, label: "Find people", to: "/people" },
  ];

  const sections: SettingsSection[] = [
    {
      title: "Preferences",
      description: "Customize your experience on PIXEL.",
      items: [
        { icon: Bell, label: "Notifications", to: "/notifications" },
        { icon: Palette, label: "Appearance", description: "Theme and display", to: "/settings/appearance" },
      ],
    },
    {
      title: "Audience and visibility",
      description: "Control who can see what you share on PIXEL.",
      items: [
        { icon: User, label: "Profile details", description: "Name, photo and bio", to: user ? `/profile/${user.id}` : "/auth" },
        { icon: Shield, label: "Privacy & security", description: "Blocking, password, download or delete your data", to: "/settings/privacy" },
        { icon: Users, label: "Stories: Close Friends", description: "Who sees your Close Friends stories", to: "/home?stories=close-friends" },
      ],
    },
    {
      title: "Your activity",
      items: [
        { icon: Heart, label: "Story highlights", to: "/home?stories=highlights" },
        { icon: Bookmark, label: "Saved posts", to: "/saved" },
        { icon: Images, label: "Photo albums", to: user ? `/albums/${user.id}` : "/albums" },
        { icon: BarChart3, label: "Insights", description: "Professional dashboard", to: "/insights" },
      ],
    },
    {
      title: "Accounts and subscriptions",
      items: [
        { icon: Link2, label: "Accounts Center", description: "Password, security and connected experiences", to: "/accounts" },
        { icon: Sparkles, label: "Aura Season", description: "Your Aura, league, crew, shop and trophies", to: "/aura" },
        { icon: BadgeCheck, label: "Plans and badges", description: "Spark, Nova, Eclipse and Verified", to: "/premium" },
      ],
    },
    ...(isAdmin ? [{
      title: "Admin",
      description: "Tools only the PIXEL team can see.",
      items: [
        { icon: ShieldAlert, label: "Admin", description: "Members, reports, plans and the team", to: "/admin" },
      ],
    }] : []),
    {
      title: "Tools and resources",
      items: [
        { icon: Download, label: IS_LITE ? "Download PIXEL Lite for Android" : "Download the Android app", href: APK_URL },
        { icon: Info, label: "About PIXEL", to: "/about" },
        ...legalLinks.map(({ path, label }) => ({ icon: path === "/delete-account" ? Trash2 : FileText, label, to: path })),
      ],
    },
  ];

  const needle = query.trim().toLowerCase();
  const matches = (item: SettingsItem) => !needle
    || item.label.toLowerCase().includes(needle)
    || Boolean(item.description?.toLowerCase().includes(needle));
  const visibleSections = sections
    .map((section) => ({ ...section, items: section.items.filter(matches) }))
    .filter((section) => section.items.length);
  const visibleShortcuts = shortcuts.filter(matches);

  const renderRow = (item: SettingsItem) => {
    const { icon: Icon, label, description, to, href, onClick } = item;
    const className = "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent";
    const content = (
      <>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{label}</span>
          {description && <span className="block truncate text-xs text-muted-foreground">{description}</span>}
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </>
    );
    return href ? (
      <a key={label} href={href} className={className}>{content}</a>
    ) : (
      <button key={label} onClick={onClick ?? (() => to && navigate(to))} className={className}>{content}</button>
    );
  };

  const displayName = profile?.full_name || profile?.username || user?.user_metadata?.username || "Your profile";

  return (
    <div className="relative z-10 min-h-screen pb-16">
      <Header />
      <main className="container mx-auto max-w-lg px-4 py-6">
        <h1 className="mb-4 text-2xl font-bold">Settings &amp; privacy</h1>

        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings" aria-label="Search settings" className="rounded-full pl-9" />
        </div>

        {user && !needle && (
          <button
            onClick={() => navigate(`/profile/${user.id}`)}
            className="mb-4 flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-left shadow-sm hover:bg-accent"
          >
            <Avatar className="h-12 w-12">
              <AvatarImage src={profile?.avatar_url ?? undefined} />
              <AvatarFallback>{displayName[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{displayName}</span>
              <span className="block text-xs text-muted-foreground">See your profile</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        )}

        {IS_LITE && (!needle || "data saver videos photos".includes(needle) || needle.includes("data")) && <DataSaverSettings />}

        {(!needle || "push notifications".includes(needle) || needle.includes("push")) && <PushSettings />}
        {user && (!needle || "choose your notifications reactions comments mentions".includes(needle) || needle.includes("notif")) && <NotificationChoices />}

        {visibleShortcuts.length > 0 && (
          <section className="mb-6">
            <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">Your shortcuts</h2>
            <div className="grid grid-cols-2 gap-2">
              {visibleShortcuts.map(({ icon: Icon, label, to }) => (
                <button key={label} onClick={() => to && navigate(to)} className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-3 text-left shadow-sm hover:bg-accent">
                  <Icon className="h-6 w-6 text-primary" />
                  <span className="text-sm font-medium">{label}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {visibleSections.map((section) => (
          <section key={section.title} className="mb-6">
            <h2 className="px-1 text-base font-semibold">{section.title}</h2>
            {section.description && !needle && <p className="mb-2 px-1 text-xs text-muted-foreground">{section.description}</p>}
            <div className="mt-2 overflow-hidden rounded-xl border border-border bg-card shadow-sm divide-y divide-border">
              {section.items.map(renderRow)}
            </div>
          </section>
        ))}

        {needle && !visibleSections.length && !visibleShortcuts.length && (
          <p className="py-10 text-center text-sm text-muted-foreground">No settings match “{query}”.</p>
        )}

        {user && (
          <Button variant="destructive" className="w-full" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Log Out
          </Button>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Sponsored by <span className="font-semibold">JAVA PRIME</span> &amp; <span className="font-semibold">JP7 ULTRA</span>
        </p>
      </main>
      <BottomNav />
    </div>
  );
};

export default Settings;
