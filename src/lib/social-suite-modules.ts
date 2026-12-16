import type { LucideIcon } from "lucide-react";
import {
  Bot,
  CalendarDays,
  Clapperboard,
  Compass,
  Heart,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  Wallet,
} from "lucide-react";

export type SuiteControl = {
  id: string;
  label: string;
  detail: string;
  kind: "toggle" | "workflow";
  initialValue?: boolean;
};

export type SuiteModule = {
  id: string;
  title: string;
  summary: string;
  icon: LucideIcon;
  destination?: string;
  destinationLabel?: string;
  controls: SuiteControl[];
};

export const socialSuiteModules: SuiteModule[] = [
  {
    id: "identity",
    title: "Identity & connections",
    summary: "Profiles, friend requests, followers, lists, and account visibility.",
    icon: UsersRound,
    destination: "/friends",
    destinationLabel: "Open Friends",
    controls: [
      { id: "promode", label: "Professional mode", detail: "Enable creator-facing profile tools while keeping your friends list.", kind: "toggle" },
      { id: "close-friends", label: "Close Friends list", detail: "Manage a smaller audience for stories and selected posts.", kind: "workflow" },
      { id: "profile-preview", label: "View As privacy preview", detail: "Preview the profile as a public visitor or a friend.", kind: "workflow" },
      { id: "profile-lock", label: "Profile lock", detail: "Limit profile media visibility for people who are not connected.", kind: "toggle" },
    ],
  },
  {
    id: "feed",
    title: "Feeds & publishing",
    summary: "Feed modes, post audiences, reactions, topic controls, and creator scheduling.",
    icon: Compass,
    destination: "/home",
    destinationLabel: "Open Home Feed",
    controls: [
      { id: "feed-favorites", label: "Favorites feed", detail: "Prioritize starred friends and pages in a focused feed.", kind: "workflow" },
      { id: "topic-tuner", label: "Your Algorithm topics", detail: "Review topics you want to see more or less often.", kind: "workflow" },
      { id: "tag-review", label: "Review tags before they appear", detail: "Hold profile tags for approval before adding them to your profile.", kind: "toggle", initialValue: true },
      { id: "post-schedule", label: "Schedule a post", detail: "Choose a future publishing time for a creator post.", kind: "workflow" },
    ],
  },
  {
    id: "video",
    title: "Stories, Reels & Live",
    summary: "Short video, story audiences, live rooms, drafts, and archive controls.",
    icon: Clapperboard,
    destination: "/reels",
    destinationLabel: "Open Reels",
    controls: [
      { id: "story-audience", label: "Custom story audience", detail: "Choose who can view a story and who is excluded.", kind: "workflow" },
      { id: "reel-captions", label: "Auto-captions preview", detail: "Preview caption visibility for short-form video.", kind: "toggle", initialValue: true },
      { id: "live-room", label: "Start a live-room demo", detail: "Open the existing live-video experience.", kind: "workflow" },
      { id: "story-archive", label: "Story archive", detail: "Review the archive and highlights workflow.", kind: "workflow" },
    ],
  },
  {
    id: "verification",
    title: "Verification & safety",
    summary: "Verification entry points, reporting, blocking, and account protection.",
    icon: ShieldCheck,
    destination: "/verification",
    destinationLabel: "Open Verification",
    controls: [
      { id: "selfie-check", label: "Identity check walkthrough", detail: "Review the verification steps without submitting identity documents.", kind: "workflow" },
      { id: "login-alerts", label: "Login alerts", detail: "Enable a demo preference for unfamiliar sign-ins.", kind: "toggle", initialValue: true },
      { id: "impersonation-monitor", label: "Impersonation monitoring", detail: "Preview account-protection controls; no monitoring service is connected.", kind: "toggle" },
      { id: "security-review", label: "Security review", detail: "Open privacy and account-safety settings.", kind: "workflow" },
    ],
  },
  {
    id: "messaging",
    title: "Messenger & calls",
    summary: "Conversation controls, message requests, disappearing timers, and call entry points.",
    icon: MessageCircle,
    destination: "/messages",
    destinationLabel: "Open Messages",
    controls: [
      { id: "message-requests", label: "Message request filtering", detail: "Review a demo inbox separation preference.", kind: "toggle", initialValue: true },
      { id: "disappearing", label: "Disappearing messages", detail: "Preview a 24-hour, 7-day, or 90-day timer selection.", kind: "workflow" },
      { id: "read-receipts", label: "Read receipts", detail: "Control whether a conversation shows when a message is read.", kind: "toggle", initialValue: true },
      { id: "call-demo", label: "Call room", detail: "Open the existing messaging and call experience.", kind: "workflow" },
    ],
  },
  {
    id: "pages",
    title: "Pages & business tools",
    summary: "Page roles, inbox, content planning, insights, and ad campaign controls.",
    icon: SlidersHorizontal,
    controls: [
      { id: "page-inbox", label: "Unified Page inbox", detail: "Preview a shared queue for Page conversations.", kind: "workflow" },
      { id: "content-calendar", label: "Content planner", detail: "Review a publishing calendar for posts, stories, and Reels.", kind: "workflow" },
      { id: "page-roles", label: "Page role review", detail: "Review the least-privilege roles available to collaborators.", kind: "workflow" },
      { id: "ad-transparency", label: "Ad transparency", detail: "Preview why-an-ad disclosure controls.", kind: "workflow" },
    ],
  },
  {
    id: "groups",
    title: "Groups & moderation",
    summary: "Membership questions, post approval, moderation rules, and community events.",
    icon: UsersRound,
    destination: "/groups",
    destinationLabel: "Open Groups",
    controls: [
      { id: "anonymous-posting", label: "Anonymous posting", detail: "Allow eligible members to submit a post without a public name.", kind: "toggle" },
      { id: "post-approval", label: "Post approval queue", detail: "Require moderator review before member posts go live.", kind: "toggle", initialValue: true },
      { id: "admin-assist", label: "Admin Assist rules", detail: "Preview automated moderation rule configuration.", kind: "workflow" },
      { id: "group-calendar", label: "Group calendar", detail: "Review a shared events and learning-units workflow.", kind: "workflow" },
    ],
  },
  {
    id: "marketplace",
    title: "Marketplace & commerce",
    summary: "Listings, saved items, seller communication, and order-status workflows.",
    icon: ShoppingBag,
    destination: "/trading",
    destinationLabel: "Open Marketplace",
    controls: [
      { id: "listing-builder", label: "Create a listing", detail: "Open the existing marketplace/trading area.", kind: "workflow" },
      { id: "price-alerts", label: "Price-drop alerts", detail: "Enable a demo alert preference for saved items.", kind: "toggle" },
      { id: "seller-tools", label: "Seller tools", detail: "Preview listing quality and inventory controls.", kind: "workflow" },
      { id: "pickup-planner", label: "Pickup planner", detail: "Review a safe meetup planning workflow.", kind: "workflow" },
    ],
  },
  {
    id: "events",
    title: "Events, dating & collections",
    summary: "RSVPs, isolated dating preferences, secret crushes, saved collections, and memories.",
    icon: CalendarDays,
    destination: "/saved",
    destinationLabel: "Open Saved",
    controls: [
      { id: "event-rsvp", label: "Event RSVP", detail: "Set an RSVP state for an event invitation.", kind: "workflow" },
      { id: "dating-opt-in", label: "Dating profile opt-in", detail: "Keep a dating profile separate from the main friends graph.", kind: "toggle" },
      { id: "secret-crush", label: "Secret Crush list", detail: "Preview mutual-match controls; no profile is shared from this demo.", kind: "workflow" },
      { id: "saved-collections", label: "Saved collections", detail: "Open your saved posts and collection workflow.", kind: "workflow" },
    ],
  },
  {
    id: "creator",
    title: "Creator earnings",
    summary: "Eligibility, subscriptions, branded content, Stars, and payout records.",
    icon: Wallet,
    destination: "/reels/dashboard",
    destinationLabel: "Open Creator Dashboard",
    controls: [
      { id: "monetization-eligibility", label: "Eligibility checklist", detail: "Review program requirements before enabling monetization.", kind: "workflow" },
      { id: "subscriber-content", label: "Subscriber-only content", detail: "Preview controls for exclusive posts and chats.", kind: "toggle" },
      { id: "paid-partnership", label: "Paid partnership disclosure", detail: "Enable a disclosure reminder for sponsored content.", kind: "toggle", initialValue: true },
      { id: "payout-ledger", label: "Payout ledger", detail: "View the existing creator analytics area.", kind: "workflow" },
    ],
  },
  {
    id: "assistant",
    title: "AI assistant",
    summary: "Contextual assistant entry points, public search, and creator drafting tools.",
    icon: Bot,
    destination: "/home",
    destinationLabel: "Open Home & Assistant",
    controls: [
      { id: "ai-search", label: "AI search mode", detail: "Preview an AI-assisted discovery preference.", kind: "toggle" },
      { id: "creator-drafts", label: "Creator draft assistant", detail: "Review a content-idea drafting workflow.", kind: "workflow" },
      { id: "assistant-context", label: "Context permissions", detail: "Limit assistant context to content you choose to share.", kind: "toggle", initialValue: true },
    ],
  },
  {
    id: "settings",
    title: "Settings & account control",
    summary: "Audience, notifications, accessibility, data controls, and account lifecycle.",
    icon: SlidersHorizontal,
    destination: "/settings/privacy",
    destinationLabel: "Open Privacy Settings",
    controls: [
      { id: "quiet-mode", label: "Quiet mode", detail: "Pause non-essential push notifications for a selected time.", kind: "toggle" },
      { id: "reduced-motion", label: "Reduced motion", detail: "Prefer fewer motion effects in the interface.", kind: "toggle" },
      { id: "search-indexing", label: "Search engine indexing", detail: "Control whether public profile pages can appear in search engines.", kind: "toggle" },
      { id: "data-download", label: "Download information archive", detail: "Preview the account data export request workflow.", kind: "workflow" },
      { id: "account-lifecycle", label: "Deactivate or delete account", detail: "Review account ownership and grace-period options.", kind: "workflow" },
    ],
  },
];
