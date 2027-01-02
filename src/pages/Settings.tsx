import { IS_PLAY } from "@/lib/play";
import { isNativeApp } from "@/lib/permissions";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck, BarChart3, Bell, Bookmark, Briefcase, Cake, CalendarDays, ChevronRight, Download, FileText,
  Flag, Heart, HeartHandshake, Images, Info, Link2, LogOut, Music, Palette, PlayCircle, Radio, Search,
  Shield, ShieldAlert, Store, Trash2, User, UserPlus, Users, UsersRound, Sparkles, Wallet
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
import { openPrimePay } from "@/lib/primepay";
import { AuroraSettings } from "@/components/AuroraSettings";
import { DataSaverSettings } from "@/components/DataSaverSettings";
import { LanguageChoice } from "@/components/LanguageChoice";
import { LANGUAGES } from "@/lib/languages";
import { tr, trText } from "@/lib/i18n";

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
    toast.success(tr("Logged out successfully"));
    navigate("/auth");
  };

  const shortcuts: SettingsItem[] = [
    { icon: Users, label: tr("Friends"), to: "/friends" },
    { icon: UsersRound, label: tr("Groups"), to: "/groups" },
    { icon: PlayCircle, label: tr("Watch"), to: "/watch" },
    { icon: Store, label: tr("Marketplace"), to: "/marketplace" },
    { icon: Bookmark, label: tr("Saved"), to: "/saved" },
    { icon: CalendarDays, label: tr("Events"), to: "/events" },
    { icon: Cake, label: tr("Birthdays & memories"), to: "/birthdays" },
    { icon: Flag, label: tr("Pages"), to: "/pages" },
    { icon: Briefcase, label: tr("Jobs"), to: "/jobs" },
    ...(IS_PLAY ? [] : [{ icon: HeartHandshake, label: tr("Fundraisers"), to: "/fundraisers" }]),
    { icon: Radio, label: tr("Live"), to: "/live" },
    { icon: Music, label: tr("Music Hub"), to: "/music" },
    { icon: Search, label: tr("Explore"), to: "/explore" },
    { icon: UserPlus, label: tr("Find people"), to: "/people" },
  ];

  const sections: SettingsSection[] = [
    {
      title: tr("Preferences"),
      description: tr("Customize your experience on PIXEL."),
      items: [
        { icon: Bell, label: tr("Notifications"), to: "/notifications" },
        { icon: Palette, label: tr("Appearance"), description: tr("Theme and display"), to: "/settings/appearance" },
      ],
    },
    {
      title: tr("Audience and visibility"),
      description: tr("Control who can see what you share on PIXEL."),
      items: [
        { icon: User, label: tr("Profile details"), description: tr("Name, photo and bio"), to: user ? `/profile/${user.id}` : "/auth" },
        { icon: Shield, label: tr("Privacy & security"), description: tr("Blocking, password, download or delete your data"), to: "/settings/privacy" },
        { icon: Users, label: tr("Stories: Close Friends"), description: tr("Who sees your Close Friends stories"), to: "/home?stories=close-friends" },
      ],
    },
    {
      title: tr("Your activity"),
      items: [
        { icon: Heart, label: tr("Story highlights"), to: "/home?stories=highlights" },
        { icon: Bookmark, label: tr("Saved posts"), to: "/saved" },
        { icon: Images, label: tr("Photo albums"), to: user ? `/albums/${user.id}` : "/albums" },
        { icon: BarChart3, label: tr("Insights"), description: tr("Professional dashboard"), to: "/insights" },
      ],
    },
    {
      title: tr("Accounts and subscriptions"),
      items: [
        { icon: Link2, label: tr("Accounts Center"), description: tr("Password, security and connected experiences"), to: "/accounts" },
        { icon: Sparkles, label: tr("Aura Season"), description: tr("Your Aura, league, crew, shop and trophies"), to: "/aura" },
        ...(IS_PLAY ? [] : [
          { icon: BadgeCheck, label: tr("Plans and badges"), description: tr("Spark, Nova, Eclipse and Verified"), to: "/premium" },
          { icon: Wallet, label: tr("Prime Pay wallet"), description: tr("Send money, tips and M-Pesa withdrawals"), onClick: () => void openPrimePay("/") },
        ]),
      ],
    },
    ...(isAdmin ? [{
      title: tr("Admin"),
      description: tr("Tools only the PIXEL team can see."),
      items: [
        { icon: ShieldAlert, label: tr("Admin"), description: tr("Members, reports, plans and the team"), to: "/admin" },
      ],
    }] : []),
    {
      title: tr("Tools and resources"),
      items: [
        // Already in the app: the download is only for people on the website.
        ...(isNativeApp() ? [] : [{ icon: Download, label: IS_LITE ? tr("Download PIXEL Lite for Android") : tr("Download the Android app"), href: APK_URL }]),
        { icon: Info, label: tr("About PIXEL"), to: "/about" },
        ...legalLinks.map(({ path, label }) => ({ icon: path === "/delete-account" ? Trash2 : FileText, label: trText(label), to: path })),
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
    const className = "flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-accent";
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

  const displayName = profile?.full_name || profile?.username || user?.user_metadata?.username || tr("Your profile");

  return (
    <div className="relative z-10 min-h-screen pb-16">
      <Header />
      <main className="container mx-auto max-w-lg px-4 py-6">
        <h1 className="mb-4 text-2xl font-bold">{tr("Settings & privacy")}</h1>

        <div className="relative mb-4">
          <Search className="pointer-events-none absolute start-3 z-10 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tr("Search settings")} aria-label={tr("Search settings")} className="rounded-full ps-9" />
        </div>

        {user && !needle && (
          <button
            onClick={() => navigate(`/profile/${user.id}`)}
            className="mb-4 flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-start shadow-sm hover:bg-accent"
          >
            <Avatar className="h-12 w-12">
              <AvatarImage src={profile?.avatar_url ?? undefined} />
              <AvatarFallback>{displayName[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{displayName}</span>
              <span className="block text-xs text-muted-foreground">{tr("See your profile")}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        )}

        {(!needle || `language lugha ${tr("Search languages")} ${Object.values(LANGUAGES).map((l) => `${l.name} ${l.english}`).join(" ")}`.toLowerCase().includes(needle)) && <LanguageChoice />}

        {user && (!needle || `aurora ai voice hey dj ${tr("Aurora").toLowerCase()}`.includes(needle) || needle.includes("voice")) && <AuroraSettings />}

        {IS_LITE && (!needle || `data saver videos photos ${tr("Data saver").toLowerCase()}`.includes(needle) || needle.includes("data")) && <DataSaverSettings />}

        {(!needle || `push notifications ${tr("Push notifications").toLowerCase()}`.includes(needle) || needle.includes("push")) && <PushSettings />}
        {user && (!needle || `choose your notifications reactions comments mentions ${tr("Choose your notifications").toLowerCase()}`.includes(needle) || needle.includes("notif")) && <NotificationChoices />}

        {visibleShortcuts.length > 0 && (
          <section className="mb-6">
            <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{tr("Your shortcuts")}</h2>
            <div className="grid grid-cols-2 gap-2">
              {visibleShortcuts.map(({ icon: Icon, label, to }) => (
                <button key={label} onClick={() => to && navigate(to)} className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-3 text-start shadow-sm hover:bg-accent">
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
          <p className="py-10 text-center text-sm text-muted-foreground">{tr("No settings match “{query}”.", { query })}</p>
        )}

        {user && (
          <Button variant="destructive" className="w-full" onClick={handleLogout}>
            <LogOut className="me-2 h-4 w-4" />
            {tr("Log Out")}
          </Button>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          {tr("Sponsored by")} <span className="font-semibold">JAVA PRIME</span> &amp; <span className="font-semibold">JP7 ULTRA</span>
        </p>
      </main>
      <BottomNav />
    </div>
  );
};

export default Settings;
