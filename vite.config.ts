import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";
import { publicPages, type PublicPath } from "./src/lib/public-seo";
import { renderPrivateHtml, renderPublicHtml } from "./src/lib/public-html";

function publicSeoHtml(basePath: string): Plugin {
  return {
    name: "pixel-public-seo",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        if (context.server && context.path !== "/" && context.path !== "/index.html") {
          return context.path in publicPages ? renderPublicHtml(html, context.path as PublicPath) : renderPrivateHtml(html);
        }
        return html;
      },
    },
    generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (!index || index.type !== "asset") return;
      const shell = typeof index.source === "string"
        ? index.source
        : new TextDecoder().decode(index.source);
      index.source = renderPublicHtml(shell, "/");
      for (const route of (Object.keys(publicPages) as PublicPath[]).filter((path) => path !== "/")) {
        this.emitFile({ type: "asset", fileName: `${route.slice(1)}/index.html`, source: renderPublicHtml(shell, route) });
      }
      this.emitFile({ type: "asset", fileName: "app/index.html", source: renderPrivateHtml(shell) });
      for (const route of [
        "auth", "home", "post", "profile", "create", "explore", "reels", "reels/dashboard",
        "messages", "notifications", "settings", "settings/appearance", "settings/privacy",
        "music", "sports", "camera", "people", "friends", "live", "saved", "groups", "verification",
        "events", "pages", "marketplace", "jobs", "fundraisers", "birthdays", "watch", "albums", "tag", "u",
        "premium", "accounts", "insights", "aura", "aura/shop", "aura/crew", "admin", "admin/aura", "admin/plans", "admin/verification", "admin/members", "admin/reports", "admin/announcements", "admin/team", "admin/log", "reset-password", "landing",
        ".lovable/oauth/consent",
      ]) {
        this.emitFile({ type: "asset", fileName: `${route}/index.html`, source: renderPrivateHtml(shell) });
      }
      this.emitFile({
        type: "asset",
        fileName: "404.html",
        source: renderPrivateHtml(shell).replace(
          '<div id="root"></div>',
          `<div id="root"><main><h1>404 — Page not found</h1><a href="${basePath}">Return to PIXEL</a></main></div>`,
        ),
      });
    },
  };
}

// Open the connection to Supabase while the app's JavaScript is still downloading.
function preconnectSupabase(supabaseUrl: string | undefined): Plugin {
  return {
    name: "pixel-preconnect-supabase",
    transformIndexHtml() {
      if (!supabaseUrl) return [];
      let origin: string;
      try {
        origin = new URL(supabaseUrl).origin;
      } catch {
        return [];
      }
      return [
        { tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: "" }, injectTo: "head" },
        { tag: "link", attrs: { rel: "dns-prefetch", href: origin }, injectTo: "head" },
      ];
    },
  };
}

// Libraries change less often than app code; separate chunks stay cached between deploys.
const vendorChunks: Record<string, string[]> = {
  "vendor-react": ["react", "react-dom", "react-router-dom", "scheduler"],
  "vendor-supabase": ["@supabase/"],
  "vendor-query": ["@tanstack/"],
  "vendor-icons": ["lucide-react"],
};

function vendorChunk(id: string) {
  if (!id.includes("node_modules")) return undefined;
  const modulePath = id.split("node_modules/").pop() ?? "";
  for (const [chunk, packages] of Object.entries(vendorChunks)) {
    if (packages.some((name) => name.endsWith("/") ? modulePath.startsWith(name) : modulePath === name || modulePath.startsWith(`${name}/`))) {
      return chunk;
    }
  }
  return undefined;
}

// PIXEL Lite (VITE_LITE=true): same app, light build for low-end phones. Rename every page,
// keep search engines on full PIXEL, and drop the splash screen's glow and pulse.
function liteHtml(): Plugin {
  const lighten = (html: string) => html
    .replace(/<title>PIXEL/g, "<title>PIXEL Lite")
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")PIXEL/g, "$1PIXEL Lite")
    .replace(/(<meta property="og:site_name" content=")PIXEL"/, '$1PIXEL Lite"')
    .replace(/<meta name="robots" content="[^"]*"/, '<meta name="robots" content="noindex, follow"')
    .replace(/aria-label="Loading PIXEL"/, 'aria-label="Loading PIXEL Lite"')
    .replace(/box-shadow:0 0 48px rgba\(168,85,247,\.35\);animation:boot-pulse 1\.6s ease-in-out infinite/, "");
  return {
    name: "pixel-lite-html",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === "asset" && file.fileName.endsWith(".html")) {
          const source = typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
          file.source = lighten(source);
        }
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const basePath = env.VITE_BASE_PATH || "/";
  const lite = env.VITE_LITE === "true";

  return {
    base: basePath,
    envDir: process.cwd(),
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(env.VITE_SUPABASE_URL ?? ""),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""),
      "import.meta.env.VITE_SUPABASE_PROJECT_ID": JSON.stringify(env.VITE_SUPABASE_PROJECT_ID ?? ""),
      // Set to "true" only in Android builds that include google-services.json.
      "import.meta.env.VITE_ANDROID_PUSH": JSON.stringify(env.VITE_ANDROID_PUSH ?? ""),
      // "true" builds PIXEL Lite (src/lib/lite.ts).
      "import.meta.env.VITE_LITE": JSON.stringify(lite ? "true" : ""),
    },
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [react(), mcpPlugin(), mode === "development" && componentTagger(), preconnectSupabase(env.VITE_SUPABASE_URL), publicSeoHtml(basePath), lite && liteHtml()].filter(Boolean),
    build: {
      // Lite also runs on older Android WebViews (Chrome 69, Android 6 phones that never updated it).
      ...(lite ? { target: ["es2018", "chrome69"], cssTarget: "chrome69" } : {}),
      rollupOptions: {
        output: { manualChunks: vendorChunk },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
