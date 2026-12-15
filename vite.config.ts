import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";
import { renderPrivateHtml, renderPublicHtml } from "./src/lib/public-html";

function publicSeoHtml(): Plugin {
  return {
    name: "primegram-public-seo",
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
      if (!index || index.type !== "asset" || typeof index.source !== "string") return;
      const shell = index.source;
      index.source = renderPublicHtml(shell, "/");
      this.emitFile({ type: "asset", fileName: "about/index.html", source: renderPublicHtml(shell, "/about") });
      this.emitFile({ type: "asset", fileName: "app/index.html", source: renderPrivateHtml(shell) });
      this.emitFile({ type: "asset", fileName: "404.html", source: renderPrivateHtml(shell).replace('<div id="root"></div>', '<div id="root"><main><h1>404 — Page not found</h1><a href="/">Return to Primegram Extreme</a></main></div>') });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    envDir: process.cwd(),
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(env.VITE_SUPABASE_URL ?? ""),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""),
      "import.meta.env.VITE_SUPABASE_PROJECT_ID": JSON.stringify(env.VITE_SUPABASE_PROJECT_ID ?? ""),
    },
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [react(), mcpPlugin(), mode === "development" && componentTagger(), publicSeoHtml()].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
