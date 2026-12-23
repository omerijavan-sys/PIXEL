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
- [x] Push notifications for messages, mentions and story replies/reactions on web (Settings switch, `pixel-push` function, service worker)
- [x] Apply `20261217130000_pixel_push_notifications` to the live `pixel` schema and deploy `pixel-push` (applied and deployed 2026-12-17 with owner confirmation)
- [ ] Confirm a real push end to end: merge to `main` so the site redeploys, then turn on Settings → Push notifications and send a test
- [ ] Android push: add `GOOGLE_SERVICES_JSON` (GitHub) and `PIXEL_FCM_SERVICE_ACCOUNT` (Supabase) secrets from a Firebase project with `com.pixel.social`
- [x] Notifications (and pushes) for reactions and comments on posts and reels, including replies (`20261217150000_pixel_like_comment_notifications`)
- [x] Apply `20261217150000_pixel_like_comment_notifications` to the live `pixel` schema, then redeploy `pixel-push` (applied and deployed 2026-12-17 with owner confirmation)
- [x] Notifications (and pushes) for follows, follow requests and friend requests, including acceptances (`20261217170000_pixel_follow_friend_notifications`)
- [x] Apply `20261217170000_pixel_follow_friend_notifications` to the live `pixel` schema and redeploy `pixel-push` (applied and deployed 2026-12-17 with owner confirmation)

- [x] Fix broken parts: two-factor sign-in, hiding Activity status, links to a single post/reel/event, tappable notifications, Explore topics, private event invites, reel views, declining calls, message tampering
- [x] Apply `20261223090000_pixel_fix_broken_parts` to the live `pixel` schema and redeploy `pixel-push` (applied and deployed 2026-12-23 with owner confirmation)
- [ ] Merge `claude/sharp-mayer-yvloyy` to `main` so the site and app get these fixes; until then pushes link to `/post/…` pages the live site does not have
