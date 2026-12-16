# Roadmap

- [x] Verify required settings are present and the preview starts without “App not configured”
- [ ] Republish the published app after explicit owner confirmation; its current page is outdated
- [x] Add Apple sign-in button to the auth screen (provider enabled, button + handler wired, verified on screen)
- [x] Fix on-screen errors: `/profile` 404 / endless spinner for the bottom-bar Profile icon, `/people` 400 query error
- [x] Fix published startup configuration by explicitly loading public Vite settings for production builds
- [x] Verify Vite startup configuration in the preview
- [ ] Inspect canonical deployment, public routes, assets, and SEO metadata
- [ ] Improve public metadata, crawler rules, sitemap, and crawlable public content without exposing private pages
- [ ] Verify SEO changes, lint, and deployment limitations; report exact files and owner actions
- [x] Reject client-supplied system roles in Prime AI messages
- [ ] Resolve likes and comments visibility findings after owner confirms intended audience
- [x] Post reactions (Like, Love, Haha, Wow, Sad, Angry), comment replies, per-post audience, and direct-message reactions — needs the `20261216090000_pixel_reactions_replies_audience` migration applied to the live database
