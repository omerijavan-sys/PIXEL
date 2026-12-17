import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PermissionsPrompt } from "./components/PermissionsPrompt";
import OAuthConsent from "./pages/OAuthConsent";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { MusicPlayerProvider } from "@/contexts/MusicPlayerContext";
import { LiquidBackground } from "@/components/LiquidBackground";
import { RealtimeNotifications } from "@/components/RealtimeNotifications";
import { UniversalMusicPlayer } from "@/components/UniversalMusicPlayer";
import Welcome from "./pages/Welcome";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import Create from "./pages/Create";
import Explore from "./pages/Explore";
import Reels from "./pages/Reels";
import ReelsDashboard from "./pages/ReelsDashboard";
import Notifications from "./pages/Notifications";
import Messages from "./pages/Messages";
import People from "./pages/People";
import Settings from "./pages/Settings";
import MusicHub from "./pages/MusicHub";
import Appearance from "./pages/Appearance";
import PrivacySecurity from "./pages/PrivacySecurity";
import NotFound from "./pages/NotFound";
import ResetPassword from "./pages/ResetPassword";
import Trading from "./pages/Trading";
import Sports from "./pages/Sports";
import Camera from "./pages/Camera";
import About from "./pages/About";
import Live from "./pages/Live";
import SavedPosts from "./pages/SavedPosts";
import AdminReports from "./pages/AdminReports";
import Groups from "./pages/Groups";
import Premium from "./pages/Premium";
import AccountsCenter from "./pages/AccountsCenter";
import Insights from "./pages/Insights";
import Friends from "./pages/Friends";
import { HelmetProvider } from "react-helmet-async";
import Events from "@/pages/Events";
import PagesBiz from "@/pages/Pages";
import Marketplace from "@/pages/Marketplace";
import Jobs from "@/pages/Jobs";
import Fundraisers from "@/pages/Fundraisers";
import Birthdays from "@/pages/Birthdays";
import Watch from "@/pages/Watch";
import Albums from "@/pages/Albums";
import Hashtag from "@/pages/Hashtag";
import UserLookup from "@/pages/UserLookup";
import { RouteMetadata } from "@/components/RouteMetadata";

const queryClient = new QueryClient();
const routerBasename = import.meta.env.BASE_URL.replace(/\/$/, "") || "/";

const App = () => (
  <HelmetProvider>
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <PermissionsPrompt />
      <MusicPlayerProvider>
        <TooltipProvider>
          <LiquidBackground />
          <Toaster />
          <Sonner />
          <RealtimeNotifications />
          <UniversalMusicPlayer />
          <BrowserRouter basename={routerBasename}>
            <RouteMetadata />
            <Routes>
              <Route path="/" element={<Welcome />} />
              <Route path="/about" element={<About />} />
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
              <Route path="/reels/dashboard" element={<ReelsDashboard />} />
              <Route path="/messages" element={<Messages />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/settings/appearance" element={<Appearance />} />
              <Route path="/settings/privacy" element={<PrivacySecurity />} />
              <Route path="/music" element={<MusicHub />} />
              <Route path="/trading" element={<Trading />} />
              <Route path="/sports" element={<Sports />} />
              <Route path="/camera" element={<Camera />} />
              <Route path="/people" element={<People />} />
              <Route path="/friends" element={<Friends />} />
              <Route path="/groups" element={<Groups />} />
              <Route path="/groups/:groupId" element={<Groups />} />
              <Route path="/verification" element={<Premium />} />
              <Route path="/premium" element={<Premium />} />
              <Route path="/accounts" element={<AccountsCenter />} />
              <Route path="/insights" element={<Insights />} />
              <Route path="/live" element={<Live />} />
              <Route path="/saved" element={<SavedPosts />} />
              <Route path="/events" element={<Events />} />
              <Route path="/pages" element={<PagesBiz />} />
              <Route path="/pages/:pageId" element={<PagesBiz />} />
              <Route path="/marketplace" element={<Marketplace />} />
              <Route path="/jobs" element={<Jobs />} />
              <Route path="/fundraisers" element={<Fundraisers />} />
              <Route path="/birthdays" element={<Birthdays />} />
              <Route path="/watch" element={<Watch />} />
              <Route path="/albums" element={<Albums />} />
              <Route path="/albums/:userId" element={<Albums />} />
              <Route path="/tag/:tag" element={<Hashtag />} />
              <Route path="/u/:username" element={<UserLookup />} />
              <Route path="/admin/reports" element={<AdminReports />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </MusicPlayerProvider>
    </AuthProvider>
  </QueryClientProvider>
  </HelmetProvider>
);

export default App;
