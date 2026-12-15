# Project Decisions

- Load public Vite deployment settings explicitly with `loadEnv` and define them at build time, because Primegram is a client-only app that needs its Lovable Cloud URL and publishable key in the browser bundle.
- Keep indexable content on an explicit public-page allowlist; generate static public HTML and a separate noindex app shell so crawlers never need a user session.
- Vercel routing must preserve known app deep links and send unknown paths to a real 404; do not change CNAME or domain mappings as part of SEO work.
- Public-page copy and metadata share a source; route-specific Helmet metadata must use each page's own canonical and mark nonpublic routes noindex.
- Validate AI chat payloads at the edge-function boundary and forward only user/assistant messages, because client-supplied roles are untrusted.
- Keep Bun/Node test files outside the browser app's TypeScript project, because their runtime globals are not part of the client bundle.