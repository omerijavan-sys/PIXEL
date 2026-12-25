-- Things to buy on Plans and badges besides a plan, paid like plans (pixel-membership, Paystack, px_ references):
-- - Aura Tokens for the Aura shop, in packs.
-- - Blue Verified: the blue badge and a 10-second looping profile video, 30 days a payment, no automatic renewal.
--   The free Verified badge the team gives after checking someone (pixel_verified) stays as it is.
-- Prices are placeholders the team can change in paid_extras.
CREATE TABLE pixel.paid_extras (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('tokens', 'blue_verified')),
  tokens integer CHECK ((kind = 'tokens') = (tokens IS NOT NULL AND tokens BETWEEN 1 AND 100000)),
  days integer CHECK ((kind = 'blue_verified') = (days IS NOT NULL AND days BETWEEN 1 AND 366)),
  price_kes integer NOT NULL CHECK (price_kes BETWEEN 10 AND 1000000),
  sort integer NOT NULL DEFAULT 0
);
ALTER TABLE pixel.paid_extras ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see extras" ON pixel.paid_extras FOR SELECT USING (true);
GRANT SELECT ON pixel.paid_extras TO anon, authenticated;
INSERT INTO pixel.paid_extras (id, kind, tokens, days, price_kes, sort) VALUES
  ('tokens-50', 'tokens', 50, NULL, 100, 1),
  ('tokens-150', 'tokens', 150, NULL, 250, 2),
  ('tokens-400', 'tokens', 400, NULL, 600, 3),
  ('blue-verified', 'blue_verified', NULL, 30, 2000, 10);

-- A payment is for a plan or for an extra, never both.
ALTER TABLE pixel.membership_payments ALTER COLUMN plan DROP NOT NULL;
ALTER TABLE pixel.membership_payments ADD COLUMN extra text REFERENCES pixel.paid_extras(id);
ALTER TABLE pixel.membership_payments ADD CONSTRAINT membership_payments_one_thing CHECK ((plan IS NULL) <> (extra IS NULL));

-- Bought tokens, one row per payment. aura_tokens() counts them.
CREATE TABLE pixel.token_purchases (
  reference text PRIMARY KEY REFERENCES pixel.membership_payments(reference) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX token_purchases_user ON pixel.token_purchases (user_id);
ALTER TABLE pixel.token_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own token purchases" ON pixel.token_purchases FOR SELECT
  USING (user_id = (SELECT auth.uid()) AND (SELECT pixel.second_factor_ok()));
GRANT SELECT ON pixel.token_purchases TO authenticated;

CREATE OR REPLACE FUNCTION pixel.aura_tokens(_user_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT ((SELECT coalesce(sum(tokens), 0) FROM pixel.aura_results WHERE user_id = _user_id)
    + (SELECT coalesce(sum(amount), 0) FROM pixel.token_gifts WHERE user_id = _user_id)
    + (SELECT coalesce(sum(amount), 0) FROM pixel.token_purchases WHERE user_id = _user_id)
    - (SELECT coalesce(sum(price), 0) FROM pixel.shop_owned WHERE user_id = _user_id))::integer;
$function$;

-- Blue Verified: until when someone has it.
CREATE TABLE pixel.blue_verified (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE pixel.blue_verified ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members see their own Blue Verified" ON pixel.blue_verified FOR SELECT
  USING (user_id = (SELECT auth.uid()) AND (SELECT pixel.second_factor_ok()));
GRANT SELECT ON pixel.blue_verified TO authenticated;

CREATE OR REPLACE FUNCTION pixel.has_blue_verified(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM pixel.blue_verified b WHERE b.user_id = _user_id AND b.expires_at > now());
$function$;
REVOKE ALL ON FUNCTION pixel.has_blue_verified(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION pixel.has_blue_verified(uuid) TO authenticated, service_role;

-- The looping profile video. It shows only while its owner has Blue Verified (pixel_badges), and only
-- Blue Verified members can set one, from their own PIXEL media folder.
ALTER TABLE pixel.profiles ADD COLUMN cover_video_url text;
CREATE OR REPLACE FUNCTION pixel.guard_cover_video()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.cover_video_url IS NULL OR (TG_OP = 'UPDATE' AND NEW.cover_video_url IS NOT DISTINCT FROM OLD.cover_video_url) THEN RETURN NEW; END IF;
  IF NOT pixel.has_blue_verified(NEW.id) THEN RAISE EXCEPTION 'A profile video comes with Blue Verified'; END IF;
  IF length(NEW.cover_video_url) > 500 OR NEW.cover_video_url !~ ('^https://[a-z0-9.-]+/m/avatars/' || NEW.id::text || '/[A-Za-z0-9._-]+$') THEN
    RAISE EXCEPTION 'Upload the video in PIXEL';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION pixel.guard_cover_video() FROM public, anon, authenticated;
CREATE TRIGGER guard_cover_video BEFORE INSERT OR UPDATE OF cover_video_url ON pixel.profiles FOR EACH ROW EXECUTE FUNCTION pixel.guard_cover_video();

CREATE OR REPLACE FUNCTION pixel.start_extra_payment(_extra text)
 RETURNS TABLE(reference text, amount_kes integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _wanted pixel.paid_extras;
BEGIN
  IF _uid IS NULL OR NOT pixel.can_participate() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pixel.profiles WHERE id = _uid) THEN RAISE EXCEPTION 'Set up your PIXEL profile first'; END IF;
  SELECT * INTO _wanted FROM pixel.paid_extras e WHERE e.id = _extra;
  IF NOT FOUND THEN RAISE EXCEPTION 'This isn''t for sale'; END IF;
  IF _wanted.kind = 'blue_verified' AND (pixel.is_suspended(_uid) OR pixel.is_underage(_uid)) THEN
    RAISE EXCEPTION 'You can''t get Blue Verified right now';
  END IF;
  IF (SELECT count(*) FROM pixel.membership_payments m WHERE m.user_id = _uid AND m.paid_at IS NULL AND m.created_at > now() - INTERVAL '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Too many tries. Wait an hour and try again.';
  END IF;
  RETURN QUERY INSERT INTO pixel.membership_payments AS m (user_id, extra, amount_kes) VALUES (_uid, _wanted.id, _wanted.price_kes)
    RETURNING m.reference, m.amount_kes;
END $function$;
REVOKE ALL ON FUNCTION pixel.start_extra_payment(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION pixel.start_extra_payment(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION pixel.complete_membership_payment(_reference text, _amount_kes numeric, _channel text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _payment pixel.membership_payments;
  _extra pixel.paid_extras;
  _until timestamptz;
BEGIN
  SELECT * INTO _payment FROM pixel.membership_payments WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF _payment.paid_at IS NOT NULL THEN RETURN 'done'; END IF;
  IF _amount_kes IS DISTINCT FROM _payment.amount_kes THEN RETURN 'wrong_amount'; END IF;
  UPDATE pixel.membership_payments SET paid_at = now(), channel = _channel WHERE reference = _reference;
  IF _payment.plan IS NOT NULL THEN
    PERFORM pixel.extend_membership(_payment.user_id, _payment.plan, 30);
    INSERT INTO pixel.notifications (user_id, type, title, body)
      SELECT _payment.user_id, 'membership', initcap(m.plan) || ' is yours', 'Your plan lasts until ' || to_char(m.expires_at AT TIME ZONE 'Africa/Nairobi', 'FMDD FMMonth YYYY') || '. Thank you for supporting PIXEL.'
      FROM pixel.memberships m WHERE m.user_id = _payment.user_id;
    RETURN 'done';
  END IF;
  SELECT * INTO _extra FROM pixel.paid_extras WHERE id = _payment.extra;
  IF _extra.kind = 'tokens' THEN
    INSERT INTO pixel.token_purchases (reference, user_id, amount) VALUES (_reference, _payment.user_id, _extra.tokens);
    INSERT INTO pixel.notifications (user_id, type, title, body)
      VALUES (_payment.user_id, 'membership', _extra.tokens || ' Aura Tokens are yours', 'Spend them in the Aura shop. Thank you for supporting PIXEL.');
  ELSE
    INSERT INTO pixel.blue_verified AS b (user_id, expires_at) VALUES (_payment.user_id, now() + make_interval(days => _extra.days))
      ON CONFLICT (user_id) DO UPDATE SET expires_at = greatest(b.expires_at, now()) + make_interval(days => _extra.days), updated_at = now()
      RETURNING b.expires_at INTO _until;
    INSERT INTO pixel.notifications (user_id, type, title, body)
      VALUES (_payment.user_id, 'membership', 'Blue Verified is yours',
        'Your blue badge lasts until ' || to_char(_until AT TIME ZONE 'Africa/Nairobi', 'FMDD FMMonth YYYY') || '. You can add a looping profile video in Plans and badges.');
  END IF;
  RETURN 'done';
END $function$;

-- Badges now also say who has Blue Verified (which shows the blue badge) and their profile video.
DROP FUNCTION pixel.pixel_badges(uuid[]);
CREATE FUNCTION pixel.pixel_badges(_ids uuid[])
 RETURNS TABLE(id uuid, plan text, verified boolean, accent text, effect text, name_style text, title text, sky text, blue boolean, cover_video text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p.id, l.plan, p.pixel_verified OR b.blue, CASE WHEN l.level >= 1 THEN p.accent_color END,
      CASE WHEN l.level >= pixel.effect_level(p.profile_effect) THEN p.profile_effect END, w.name_style, w.title, w.sky,
      b.blue, CASE WHEN b.blue THEN p.cover_video_url END
    FROM pixel.profiles p
    LEFT JOIN LATERAL (SELECT s.plan, s.level FROM pixel.memberships m JOIN pixel.plans s ON s.plan = m.plan WHERE m.user_id = p.id AND m.expires_at > now()) l ON true
    LEFT JOIN LATERAL (SELECT max(x.item_id) FILTER (WHERE x.kind = 'name') AS name_style, max(x.item_id) FILTER (WHERE x.kind = 'title') AS title, max(x.item_id) FILTER (WHERE x.kind = 'sky') AS sky
      FROM pixel.shop_wearing x WHERE x.user_id = p.id) w ON true
    CROSS JOIN LATERAL (SELECT pixel.has_blue_verified(p.id) AS blue) b
    WHERE p.id = ANY (_ids[1:200]) AND (l.plan IS NOT NULL OR p.pixel_verified OR b.blue OR coalesce(w.name_style, w.title, w.sky) IS NOT NULL);
$function$;
REVOKE ALL ON FUNCTION pixel.pixel_badges(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION pixel.pixel_badges(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION pixel.personal_tables()
 RETURNS TABLE(name text, owner_columns text[], exported boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  VALUES
    ('messages', ARRAY['sender_id', 'receiver_id'], true), ('message_reactions', ARRAY['user_id'], true),
    ('group_messages', ARRAY['sender_id'], true), ('chat_group_members', ARRAY['user_id'], true),
    ('call_sessions', ARRAY['caller_id', 'receiver_id'], true), ('notifications', ARRAY['user_id', 'from_user_id'], false),
    ('posts', ARRAY['user_id'], true), ('comments', ARRAY['user_id'], true), ('likes', ARRAY['user_id'], true),
    ('poll_votes', ARRAY['user_id'], true), ('saved_posts', ARRAY['user_id'], true), ('albums', ARRAY['owner_id'], true),
    ('reels', ARRAY['user_id'], true), ('reel_comments', ARRAY['user_id'], true), ('reel_likes', ARRAY['user_id'], true),
    ('reel_views', ARRAY['viewer_id'], true), ('stories', ARRAY['user_id'], true), ('story_highlights', ARRAY['owner_id'], true),
    ('story_reactions', ARRAY['user_id'], true), ('story_replies', ARRAY['sender_id'], true), ('story_views', ARRAY['viewer_id'], true),
    ('follows', ARRAY['follower_id', 'following_id'], true), ('follow_requests', ARRAY['requester_id', 'target_id'], true),
    ('friend_requests', ARRAY['sender_id', 'receiver_id'], true), ('friendships', ARRAY['user_low_id', 'user_high_id'], true),
    ('close_friends', ARRAY['owner_id', 'friend_id'], false), ('blocked_users', ARRAY['blocker_id'], true),
    ('community_groups', ARRAY['created_by'], true), ('community_group_members', ARRAY['user_id'], true),
    ('community_group_posts', ARRAY['user_id'], true), ('events', ARRAY['host_id'], true), ('event_rsvps', ARRAY['user_id'], true),
    ('pages', ARRAY['owner_id'], true), ('page_admins', ARRAY['user_id'], true), ('page_followers', ARRAY['user_id'], true),
    ('page_posts', ARRAY['author_id'], true), ('page_post_views', ARRAY['viewer_id'], true),
    ('marketplace_listings', ARRAY['seller_id'], true), ('job_listings', ARRAY['poster_id'], true),
    ('fundraisers', ARRAY['organizer_id'], true), ('fundraiser_pledges', ARRAY['user_id'], true),
    ('live_streams', ARRAY['host_id'], true), ('live_stream_messages', ARRAY['user_id'], true),
    ('live_stream_viewers', ARRAY['viewer_id'], true), ('live_stream_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('playlists', ARRAY['user_id'], true), ('wallets', ARRAY['user_id'], true), ('push_subscriptions', ARRAY['user_id'], false),
    ('pixel_verification_requests', ARRAY['user_id'], true), ('admin_users', ARRAY['user_id'], false),
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('birthdays', ARRAY['user_id'], true), ('sign_in_checks', ARRAY['user_id'], false),
    ('memberships', ARRAY['user_id'], true), ('blue_verified', ARRAY['user_id'], true), ('token_purchases', ARRAY['user_id'], true), ('membership_payments', ARRAY['user_id'], true),
    ('aura_members', ARRAY['user_id'], true), ('aura_entries', ARRAY['user_id'], true), ('aura_results', ARRAY['user_id'], true), ('aura_gifts', ARRAY['giver_id', 'receiver_id'], false),
    ('crew_members', ARRAY['user_id'], true), ('crew_invites', ARRAY['user_id', 'invited_by'], true),
    ('shop_owned', ARRAY['user_id'], true), ('shop_wearing', ARRAY['user_id'], true), ('token_gifts', ARRAY['user_id'], true),
    ('contact_settings', ARRAY['user_id'], true),
    ('message_choices', ARRAY['user_id', 'other_id'], false),
    ('chat_group_invites', ARRAY['user_id', 'invited_by'], false),
    ('post_tags', ARRAY['user_id'], true), ('hidden_posts', ARRAY['user_id'], true),
    ('comment_reactions', ARRAY['user_id'], true), ('reel_comment_reactions', ARRAY['user_id'], true),
    ('group_calls', ARRAY['started_by'], true), ('group_call_people', ARRAY['user_id'], true), ('group_call_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('community_comments', ARRAY['user_id'], true), ('community_reactions', ARRAY['user_id'], true),
    ('chat_settings', ARRAY['user_id', 'other_id'], false), ('saved_listings', ARRAY['user_id'], true),
    ('profiles', ARRAY['id'], true);
$function$;
