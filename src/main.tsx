import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import "./index.css";
import { installNativeMediaPicker } from "./lib/pick-media";
import { DirectionProvider } from "@radix-ui/react-direction";
import { loadLanguage } from "@/lib/i18n";
import { applyAppearance } from "@/lib/appearance";
import { IS_LITE } from "@/lib/lite";

// GitHub Pages answers every unknown address with full PIXEL, links into /lite/ included. Those go to Lite's own
// front page, which puts the address back.
const base = import.meta.env.BASE_URL;
const { pathname, search, hash } = window.location;
const toLite = !IS_LITE && pathname.startsWith(`${base}lite/`) && pathname.length > base.length + 5;
if (toLite) window.location.replace(`${base}lite/?open=${encodeURIComponent(pathname.slice(base.length + 5) + search + hash)}`);
const open = IS_LITE ? new URLSearchParams(search).get("open") : null;
if (open && /^[\w-]/.test(open)) window.history.replaceState(null, "", base + open);

applyAppearance();
installNativeMediaPicker();

window.addEventListener("error", (e) => console.error("[window.error]", e.error || e.message));
window.addEventListener("unhandledrejection", (e) => console.error("[unhandledrejection]", e.reason));

const root = document.getElementById("root");

// Hide the dark boot splash from index.html once the first screen has painted.
function hideBootSplash() {
  const splash = document.getElementById("boot-splash");
  if (!splash) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      splash.classList.add("boot-hide");
      window.setTimeout(() => splash.remove(), 400);
    }),
  );
}

function renderEnvError() {
  if (!root) return;
  root.innerHTML = `
    <div style="min-height:100vh;padding:2rem;color:#fff;background:#0a0a0a;font-family:system-ui,sans-serif">
      <h1 style="font-size:22px;margin-bottom:12px">App not configured</h1>
      <p style="opacity:.8;max-width:640px;line-height:1.5">
        This deployment is missing the required environment variables
        <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>.
        Add them to your hosting provider (e.g. Vercel → Settings → Environment Variables)
        and redeploy.
      </p>
    </div>`;
}

// Start downloading the page the visitor landed on alongside the app shell,
// instead of waiting for the shell to load first.
const entryPages: Record<string, () => Promise<unknown>> = {
  "": () => import("./pages/Welcome.tsx"),
  home: () => import("./pages/Home.tsx"),
  auth: () => import("./pages/Auth.tsx"),
  profile: () => import("./pages/Profile.tsx"),
  reels: () => import("./pages/Reels.tsx"),
  messages: () => import("./pages/Messages.tsx"),
  notifications: () => import("./pages/Notifications.tsx"),
  friends: () => import("./pages/Friends.tsx"),
  settings: () => import("./pages/Settings.tsx"),
  explore: () => import("./pages/Explore.tsx"),
};

function preloadEntryPage() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const path = window.location.pathname.startsWith(base) ? window.location.pathname.slice(base.length) : window.location.pathname;
  const segments = path.split("/").filter(Boolean);
  // /profile/:id is still the Profile page; deeper paths like /settings/privacy are other pages.
  if (segments.length > 1 && segments[0] !== "profile") return;
  const load = entryPages[segments[0] ?? ""];
  if (load) void load().catch(() => undefined); // App's own lazy import reports real failures.
}

async function boot() {
  if (!root) {
    document.body.innerHTML = '<pre style="color:#fff;padding:2rem">Missing #root element in index.html</pre>';
    return;
  }

  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    console.error("[startup] Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY");
    renderEnvError();
    hideBootSplash();
    return;
  }

  try {
    // Dynamic import: if anything inside App's module graph throws at init
    // (e.g. supabase createClient with bad env), we still render an error
    // instead of a blank page.
    await loadLanguage(); // before anything that holds text
    preloadEntryPage();
    const { default: App } = await import("./App.tsx");
    createRoot(root).render(
      <ErrorBoundary>
        <DirectionProvider dir={document.documentElement.dir === "rtl" ? "rtl" : "ltr"}><App /></DirectionProvider>
      </ErrorBoundary>
    );
    hideBootSplash();
  } catch (err) {
    console.error("[startup] Failed to load App:", err);
    root.innerHTML = `
      <div style="min-height:100vh;padding:2rem;color:#fff;background:#0a0a0a;font-family:system-ui,sans-serif">
        <h1 style="font-size:22px;margin-bottom:12px">Failed to start app</h1>
        <pre style="white-space:pre-wrap;background:rgba(255,255,255,.06);padding:16px;border-radius:8px;font-size:13px">${
          (err as Error)?.stack || (err as Error)?.message || String(err)
        }</pre>
      </div>`;
    hideBootSplash();
  }
}

if (!toLite) boot();
