import { IS_PLAY } from "@/lib/play";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PermissionsPrompt } from "./components/PermissionsPrompt";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { MusicPlayerProvider } from "@/contexts/MusicPlayerContext";
import { LiquidBackground } from "@/components/LiquidBackground";
import { GroupCallProvider } from "@/contexts/GroupCallContext";
import { RealtimeNotifications } from "@/components/RealtimeNotifications";
import { UniversalMusicPlayer } from "@/components/UniversalMusicPlayer";
import { AuroraHost } from "@/components/AuroraHost";
import { HelmetProvider } from "react-helmet-async";
import { RouteMetadata } from "@/components/RouteMetadata";
import { lazy, Suspense, useEffect } from "react";
import { PageLoader } from "@/components/PageLoader";
import { AccountGate } from "@/components/AccountGate";
import { legalPaths } from "@/lib/legal";
import { IS_LITE, useLiteDocumentClass } from "@/lib/lite";

// Each page is its own chunk, so the first screen only downloads the code it needs.
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const Welcome = lazy(() => import("./pages/Welcome"));
const Index = lazy(() => import("./pages/Index"));
const SeriesPage = lazy(() => import("./pages/SeriesPage"));
const CommunityPost = lazy(() => import("./pages/CommunityPost"));
const Auth = lazy(() => import("./pages/Auth"));
const Home = lazy(() => import("./pages/Home"));
const Profile = lazy(() => import("./pages/Profile"));
const Create = lazy(() => import("./pages/Create"));
const Explore = lazy(() => import("./pages/Explore"));
const Reels = lazy(() => import("./pages/Reels"));
const ReelsDashboard = lazy(() => import("./pages/ReelsDashboard"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Messages = lazy(() => import("./pages/Messages"));
const People = lazy(() => import("./pages/People"));
const Settings = lazy(() => import("./pages/Settings"));
const MusicHub = lazy(() => import("./pages/MusicHub"));
const MusicForYou = lazy(() => import("./pages/MusicForYou"));
const Appearance = lazy(() => import("./pages/Appearance"));
const PrivacySecurity = lazy(() => import("./pages/PrivacySecurity"));
const NotFound = lazy(() => import("./pages/NotFound"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Sports = lazy(() => import("./pages/Sports"));
const Camera = lazy(() => import("./pages/Camera"));
const About = lazy(() => import("./pages/About"));
const Legal = lazy(() => import("./pages/Legal"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const Live = lazy(() => import("./pages/Live"));
const SavedPosts = lazy(() => import("./pages/SavedPosts"));
const Aura = lazy(() => import("./pages/Aura"));
const AuraShop = lazy(() => import("./pages/AuraShop"));
const AuraCrew = lazy(() => import("./pages/AuraCrew"));
const AuraRecap = lazy(() => import("./pages/AuraRecap"));
const Admin = lazy(() => import("./pages/Admin"));
const AdminReports = lazy(() => import("./pages/AdminReports"));
const Groups = lazy(() => import("./pages/Groups"));
const Premium = lazy(() => import("./pages/Premium"));
const AccountsCenter = lazy(() => import("./pages/AccountsCenter"));
const Insights = lazy(() => import("./pages/Insights"));
const Friends = lazy(() => import("./pages/Friends"));
const Events = lazy(() => import("@/pages/Events"));
const PagesBiz = lazy(() => import("@/pages/Pages"));
const Marketplace = lazy(() => import("@/pages/Marketplace"));
const Jobs = lazy(() => import("@/pages/Jobs"));
const Fundraisers = lazy(() => import("@/pages/Fundraisers"));
const Birthdays = lazy(() => import("@/pages/Birthdays"));
const Watch = lazy(() => import("@/pages/Watch"));
const Albums = lazy(() => import("@/pages/Albums"));
const Hashtag = lazy(() => import("@/pages/Hashtag"));
const PostDetail = lazy(() => import("@/pages/PostDetail"));
const UserLookup = lazy(() => import("@/pages/UserLookup"));

// After the first screen is up, quietly fetch the main tabs so switching to them is instant.
const preloadMainTabs = () => {
  void import("./pages/Home");
  void import("./pages/Profile");
  void import("./pages/Reels");
  void import("./pages/Messages");
  void import("./pages/Notifications");
  void import("./pages/Friends");
  void import("./pages/Create");
  void import("./pages/Settings");
};

const PreloadMainTabs = () => {
  useLiteDocumentClass();
  useEffect(() => {
    // Lite fetches each page only when it is opened, to save data and memory.
    if (IS_LITE) return;
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 1500));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(preloadMainTabs);
    return () => cancel(handle);
  }, []);
  return null;
};

// Lite keeps what it has loaded for longer and doesn't reload everything each time the app comes back to the front.
const queryClient = new QueryClient(IS_LITE ? {
  defaultOptions: {
    queries: { staleTime: 2 * 60 * 1000, gcTime: 10 * 60 * 1000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 1 },
  },
} : undefined);
const routerBasename = import.meta.env.BASE_URL.replace(/\/$/, "") || "/";

const App = () => (
  <HelmetProvider>
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <MusicPlayerProvider>
        <LiquidBackground />
        <Sonner />
        <BrowserRouter basename={routerBasename}>
          <RouteMetadata />
          <UniversalMusicPlayer />
          <AuroraHost />
          <AccountGate>
          <GroupCallProvider>
          <PermissionsPrompt />
          <RealtimeNotifications />
          <PreloadMainTabs />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Welcome />} />
              <Route path="/about" element={<About />} />
              {legalPaths.filter((path) => path !== "/delete-account").map((path) => <Route key={path} path={path} element={<Legal path={path} />} />)}
              <Route path="/delete-account" element={<DeleteAccount />} />
              <Route path="/landing" element={<Index />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/home" element={<Home />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/profile/:userId" element={<Profile />} />
              <Route path="/create" element={<Create />} />
              <Route path="/explore" element={<Explore />} />
              <Route path="/reels" element={<Reels />} />
              <Route path="/post/:postId" element={<PostDetail />} />
              <Route path="/reels/:reelId" element={<Reels />} />
              <Route path="/reels/dashboard" element={<ReelsDashboard />} />
              <Route path="/messages" element={<Messages />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/settings/appearance" element={<Appearance />} />
              <Route path="/settings/privacy" element={<PrivacySecurity />} />
              <Route path="/music" element={<MusicHub />} />
              <Route path="/music/for-you" element={IS_PLAY ? <Navigate to="/music" replace /> : <MusicForYou />} />
              <Route path="/sports" element={<Sports />} />
              <Route path="/camera" element={<Camera />} />
              <Route path="/people" element={<People />} />
              <Route path="/friends" element={<Friends />} />
              <Route path="/groups" element={<Groups />} />
              <Route path="/groups/:groupId" element={<Groups />} />
              <Route path="/groups/post/:postId" element={<CommunityPost type="group_post" />} />
              <Route path="/verification" element={IS_PLAY ? <Navigate to="/home" replace /> : <Premium />} />
              <Route path="/premium" element={IS_PLAY ? <Navigate to="/home" replace /> : <Premium />} />
              <Route path="/accounts" element={<AccountsCenter />} />
              <Route path="/insights" element={<Insights />} />
              <Route path="/live" element={<Live />} />
              <Route path="/saved" element={<SavedPosts />} />
              <Route path="/events" element={<Events />} />
              <Route path="/events/:eventId" element={<Events />} />
              <Route path="/pages" element={<PagesBiz />} />
              <Route path="/pages/:pageId" element={<PagesBiz />} />
              <Route path="/pages/post/:postId" element={<CommunityPost type="page_post" />} />
              <Route path="/marketplace" element={<Marketplace />} />
              <Route path="/jobs" element={<Jobs />} />
              <Route path="/fundraisers" element={IS_PLAY ? <Navigate to="/home" replace /> : <Fundraisers />} />
              <Route path="/birthdays" element={<Birthdays />} />
              <Route path="/series/:seriesId" element={<SeriesPage />} />
              <Route path="/watch" element={<Watch />} />
              <Route path="/albums" element={<Albums />} />
              <Route path="/albums/:userId" element={<Albums />} />
              <Route path="/tag/:tag" element={<Hashtag />} />
              <Route path="/u/:username" element={<UserLookup />} />
              <Route path="/aura" element={<Aura />} />
              <Route path="/aura/shop" element={<AuraShop />} />
              <Route path="/aura/crew" element={<AuraCrew />} />
              <Route path="/aura/recap/:month" element={<AuraRecap />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/admin/:section" element={<Admin />} />
              <Route path="/admin/reports" element={<AdminReports />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          </GroupCallProvider>
          </AccountGate>
        </BrowserRouter>
      </MusicPlayerProvider>
    </AuthProvider>
  </QueryClientProvider>
  </HelmetProvider>
);

export default App;
