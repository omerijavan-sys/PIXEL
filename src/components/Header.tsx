import { ArrowLeft, Clapperboard, Home, MessageCircle, Menu, Search, UserRound, Users, UsersRound } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Logo } from "./Logo";
import { tr } from "@/lib/i18n";

// Sizes in pixels, so the row still fits a small phone when someone picks the largest text.
const iconLink = (active: boolean) =>
  `flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full transition-colors hover:bg-accent ${active ? "text-primary" : "text-muted-foreground"}`;

export const Header = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const path = location.pathname;
  const isHome = path === "/home";
  const profilePath = user ? `/profile/${user.id}` : "/auth";

  // Back goes to the previous screen, or Home when the page was opened directly.
  const goBack = () => {
    if (window.history.length > 1 && location.key !== "default") navigate(-1);
    else navigate("/home");
  };

  const centerLinks = [
    { to: "/home", icon: Home, label: tr("Home"), active: isHome },
    { to: "/friends", icon: Users, label: tr("Friends"), active: path === "/friends" || path === "/people" },
    { to: "/reels", icon: Clapperboard, label: tr("Reels"), active: path.startsWith("/reels") },
    { to: profilePath, icon: UserRound, label: tr("Profile"), active: path.startsWith("/profile") },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur">
      <div className="container mx-auto flex h-14 items-center justify-between gap-1 px-2 sm:gap-2 sm:px-4">
        <div className="flex items-center sm:gap-1">
          {!isHome && (
            <button type="button" onClick={goBack} aria-label={tr("Go back")} className={iconLink(false)}>
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <Link to="/home" aria-label={tr("PIXEL home")}><Logo /></Link>
        </div>

        <nav className="hidden items-center gap-1 lg:flex" aria-label={tr("Main navigation")}>
          {centerLinks.map(({ to, icon: Icon, label, active }) => (
            <Link key={label} to={to} aria-label={label} aria-current={active ? "page" : undefined}
              className={`flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors hover:bg-accent ${active ? "bg-primary/10 text-primary" : "text-muted-foreground"}`}>
              <Icon className="h-5 w-5" />{label}
            </Link>
          ))}
        </nav>

        <nav className="flex items-center sm:gap-1" aria-label={tr("Shortcuts")}>
          <Link to="/explore" aria-label={tr("Search")} className={iconLink(path === "/explore")}><Search className="h-5 w-5" /></Link>
          <Link to="/groups" aria-label={tr("Groups")} className={iconLink(path.startsWith("/groups"))}><UsersRound className="h-5 w-5" /></Link>
          <Link to="/messages" aria-label={tr("Messages")} className={iconLink(path === "/messages")}><MessageCircle className="h-5 w-5" /></Link>
          <Link to="/settings" aria-label={tr("Menu")} className={iconLink(path.startsWith("/settings"))}><Menu className="h-5 w-5" /></Link>
        </nav>
      </div>
    </header>
  );
};
