import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";
import { renderPrivateHtml, renderPublicHtml } from "./src/lib/public-html";

function publicSeoHtml(basePath: string): Plugin {
  return {
    name: "pixel-public-seo",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        if (context.server && context.path !== "/" && context.path !== "/index.html") {
          return context.path === "/about" ? renderPublicHtml(html, "/about") : renderPrivateHtml(html);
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
      this.emitFile({ type: "asset", fileName: "about/index.html", source: renderPublicHtml(shell, "/about") });
      this.emitFile({ type: "asset", fileName: "app/index.html", source: renderPrivateHtml(shell) });
      for (const route of [
        "auth", "home", "profile", "create", "explore", "reels", "reels/dashboard",
        "messages", "notifications", "settings", "settings/appearance", "settings/privacy",
        "music", "trading", "sports", "camera", "people", "friends", "live", "saved", "groups", "verification",
        "events", "pages", "marketplace", "jobs", "fundraisers", "birthdays", "watch", "albums", "tag", "u",
        "admin/reports", "reset-password", "landing",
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

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const basePath = env.VITE_BASE_PATH || "/";

  return {
    base: basePath,
    envDir: process.cwd(),
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(env.VITE_SUPABASE_URL ?? ""),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""),
      "import.meta.env.VITE_SUPABASE_PROJECT_ID": JSON.stringify(env.VITE_SUPABASE_PROJECT_ID ?? ""),
      // Set to "true" only in Android builds that include google-services.json.
      "import.meta.env.VITE_ANDROID_PUSH": JSON.stringify(env.VITE_ANDROID_PUSH ?? ""),
    },
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [react(), mcpPlugin(), mode === "development" && componentTagger(), publicSeoHtml(basePath)].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
