# Project Decisions

- Load public Vite deployment settings explicitly with `loadEnv` and define them at build time, because PIXEL is a client-only app that needs its Supabase URL and publishable key in the browser bundle.
- Keep indexable content on an explicit public-page allowlist; generate static public HTML and a separate noindex app shell so crawlers never need a user session.
- Vercel routing must preserve known app deep links and send unknown paths to a real 404; do not change CNAME or domain mappings as part of SEO work.
- Public-page copy and metadata share a source; route-specific Helmet metadata must use each page's own canonical and mark nonpublic routes noindex.
- Validate AI chat payloads at the edge-function boundary and forward only user/assistant messages, because client-supplied roles are untrusted.
- Keep Bun/Node test files outside the browser app's TypeScript project, because their runtime globals are not part of the client bundle.
- PIXEL shares its logins with Primegram X: never delete from `auth.users`. Any new table holding personal data must be added to `personal_tables()`, which data export and account deletion use.
- Keep birth dates given for the age check in `account_private`, never in `profiles`, because anyone can read `profiles`. Bump `TERMS_VERSION` in `src/lib/legal.ts` when people must agree to changed terms.
- Send push notifications only from the `pixel-push` edge function, triggered by inserts into `notifications`; it trusts the database through the `push_private` secret and signed-in users only for their own devices. Keep Android push behind `VITE_ANDROID_PUSH`, because registering without `google-services.json` crashes the app.
- Keep birthdays in `birthdays`, never in `profiles`. Lists and search that pick people from `profiles` must leave out `is_deactivated` ones.
- `workers/pixel-media/worker.js` is the deployed code of the Cloudflare `pixel-media` Worker; change it here and upload it with its bindings kept. It lets moderators remove only files that `removal_allowed()` approves, and holds child-safety files instead of deleting them.
- Delete your own posts, reels, stories and listings through `deleteMyContent()`, so their files go too and reported files stay for review. Child-safety files are held, never deleted.
- AI features use the keys the Supabase project has (`GEMINI_API_KEY`, `GROQ_API_KEY`), not Lovable's gateway. Name every company that receives personal data in `src/lib/legal.ts`.
- PIXEL's team lives in `admin_users` (owner, admin, moderator), never Primegram X's `user_roles`. Admin functions start with `assert_team(level)` and record what they changed in `moderation_actions`; roles change only through `set_team_role()`.
- PIXEL's plans (`plans`, `memberships`) and Verified badge are separate from Primegram Premium; never read Primegram badges to decide what someone gets in PIXEL. Only `complete_membership_payment()` (after `pixel-membership` has asked Paystack) and `team_give_plan()` add time, and Verified is never sold.
- PIXEL's Paystack references start with `px_`. The shared account's one webhook, Primegram X's `paystack-webhook`, passes those on to `pixel-membership`; keep that route when changing either.
- Aura is counted live by `aura_scores()` from reactions, comments, follows and `aura_gifts`; only finished months are stored, in `aura_results`. It is separate from Primegram X's Aura. Never sell Aura or tokens, let plans speed it up, or show someone's Aura before they joined.
- The Aura shop (`shop_items`, looks in `src/lib/shop.ts` and `index.css`) has fixed token prices: no random boxes, no real money, no passing items on. A token balance is always worked out by `aura_tokens()`, never stored. Crews change only through their functions, and a crew must never be left without a leader.
