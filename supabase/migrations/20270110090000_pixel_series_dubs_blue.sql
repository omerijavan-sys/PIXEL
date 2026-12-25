-- Videos posted as a series, voices dubbed into other languages, and Blue Verified with everything the plans have.

-- ── Series ────────────────────────────────────────────────────────────────
-- A series belongs to one person and gathers their video posts and reels as numbered episodes.
CREATE TABLE IF NOT EXISTS public.video_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  about TEXT NOT NULL DEFAULT '' CHECK (char_length(about) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_series_user_idx ON public.video_series (user_id, created_at DESC);
ALTER TABLE public.video_series ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_series FROM anon, authenticated;
GRANT SELECT ON public.video_series TO anon, authenticated;
GRANT INSERT (user_id, title, about), UPDATE (title, about), DELETE ON public.video_series TO authenticated;
GRANT ALL ON public.video_series TO service_role;
DROP POLICY IF EXISTS "Series are visible with their profile" ON public.video_series;
CREATE POLICY "Series are visible with their profile" ON public.video_series FOR SELECT
  USING (public.can_view_profile(user_id) AND ((SELECT auth.uid()) IS NULL OR NOT public.users_block_each_other((SELECT auth.uid()), user_id)));
DROP POLICY IF EXISTS "People start their own series" ON public.video_series;
CREATE POLICY "People start their own series" ON public.video_series FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.can_participate()));
DROP POLICY IF EXISTS "People change their own series" ON public.video_series;
CREATE POLICY "People change their own series" ON public.video_series FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) AND (SELECT public.can_participate())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "People end their own series" ON public.video_series;
CREATE POLICY "People end their own series" ON public.video_series FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Two-factor code required" ON public.video_series;
CREATE POLICY "Two-factor code required" ON public.video_series AS RESTRICTIVE TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Ending a series leaves its videos up, as ordinary ones.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES public.video_series(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS episode INTEGER;
ALTER TABLE public.reels ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES public.video_series(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS episode INTEGER;
CREATE INDEX IF NOT EXISTS posts_series_idx ON public.posts (series_id, episode) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS reels_series_idx ON public.reels (series_id, episode) WHERE series_id IS NOT NULL;

-- Only your own videos go in your own series, and the database gives out the episode numbers.
CREATE OR REPLACE FUNCTION public.place_in_series()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.series_id IS NULL THEN NEW.episode := NULL; RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.series_id = OLD.series_id THEN NEW.episode := OLD.episode; RETURN NEW; END IF;
  IF NEW.video_url IS NULL THEN RAISE EXCEPTION 'Only videos can be in a series'; END IF;
  -- Locked, so two videos posted at once don't get the same number.
  PERFORM 1 FROM public.video_series s WHERE s.id = NEW.series_id AND s.user_id = NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That series isn''t yours'; END IF;
  NEW.episode := 1 + greatest(coalesce((SELECT max(p.episode) FROM public.posts p WHERE p.series_id = NEW.series_id), 0),
    coalesce((SELECT max(r.episode) FROM public.reels r WHERE r.series_id = NEW.series_id), 0));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.place_in_series() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS place_in_series ON public.posts;
CREATE TRIGGER place_in_series BEFORE INSERT OR UPDATE OF series_id, episode ON public.posts FOR EACH ROW EXECUTE FUNCTION public.place_in_series();
DROP TRIGGER IF EXISTS place_in_series ON public.reels;
CREATE TRIGGER place_in_series BEFORE INSERT OR UPDATE OF series_id, episode ON public.reels FOR EACH ROW EXECUTE FUNCTION public.place_in_series();

-- ── Dubbed voices ─────────────────────────────────────────────────────────
-- What is said in a video, as timed lines: lang '' is as it was said, the others are translations. Each is made once.
-- Only the pixel-dub function reads and writes here, after checking the viewer may see the video.
CREATE TABLE IF NOT EXISTS public.video_dubs (
  video_id UUID NOT NULL,
  lang TEXT NOT NULL,
  lines JSONB NOT NULL, -- [{"s": 1.2, "e": 3.4, "t": "..."}]
  spoken TEXT, -- the language heard, in English, such as "swahili"
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, lang)
);
-- New dubs people asked for, to share out what the AI services allow in a day.
CREATE TABLE IF NOT EXISTS public.video_dub_uses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_dub_uses_user_idx ON public.video_dub_uses (user_id, created_at);
ALTER TABLE public.video_dubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_dub_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_dubs, public.video_dub_uses FROM anon, authenticated;
GRANT ALL ON public.video_dubs, public.video_dub_uses TO service_role;

CREATE OR REPLACE FUNCTION public.claim_dub(_user UUID)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('pixel.claim_dub'));
  DELETE FROM public.video_dub_uses WHERE created_at < now() - INTERVAL '1 day';
  IF (SELECT count(*) FROM public.video_dub_uses WHERE user_id = _user) >= 20 THEN RETURN 'yours'; END IF;
  IF (SELECT count(*) FROM public.video_dub_uses) >= 200 THEN RETURN 'everyone'; END IF;
  INSERT INTO public.video_dub_uses (user_id) VALUES (_user);
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.claim_dub(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_dub(UUID) TO service_role;

-- The words go when the video goes or changes.
CREATE OR REPLACE FUNCTION public.forget_dubs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.video_dubs WHERE video_id = OLD.id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.forget_dubs() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS forget_dubs ON public.posts;
CREATE TRIGGER forget_dubs AFTER DELETE OR UPDATE OF video_url ON public.posts FOR EACH ROW WHEN (OLD.video_url IS NOT NULL) EXECUTE FUNCTION public.forget_dubs();
DROP TRIGGER IF EXISTS forget_dubs ON public.reels;
CREATE TRIGGER forget_dubs AFTER DELETE OR UPDATE OF video_url ON public.reels FOR EACH ROW EXECUTE FUNCTION public.forget_dubs();

-- ── Blue Verified has everything in the plans ─────────────────────────────
-- Paid Blue Verified counts as the top plan for every feature. The team's free Verified doesn't.
CREATE OR REPLACE FUNCTION public.effective_level(p_uid UUID)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT greatest(
    coalesce((SELECT p.level FROM public.memberships m JOIN public.plans p ON p.plan = m.plan WHERE m.user_id = p_uid AND m.expires_at > now()), 0),
    CASE WHEN public.has_blue_verified(p_uid) THEN (SELECT max(p.level) FROM public.plans p) ELSE 0 END);
$$;

-- Buying a plan is compared with the plan someone has, not with Blue Verified, so they can still buy or renew one.
CREATE OR REPLACE FUNCTION public.start_membership_payment(_plan text)
RETURNS TABLE(reference text, amount_kes integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _wanted public.plans;
BEGIN
  IF _uid IS NULL OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in to subscribe' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _uid) THEN RAISE EXCEPTION 'Set up your PIXEL profile first'; END IF;
  SELECT * INTO _wanted FROM public.plans p WHERE p.plan = _plan;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown plan'; END IF;
  IF _wanted.level < (SELECT p.level FROM public.memberships m JOIN public.plans p ON p.plan = m.plan WHERE m.user_id = _uid AND m.expires_at > now()) THEN
    RAISE EXCEPTION 'You can choose this plan when your current one ends';
  END IF;
  IF (SELECT count(*) FROM public.membership_payments m WHERE m.user_id = _uid AND m.paid_at IS NULL AND m.created_at > now() - INTERVAL '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Too many tries. Wait an hour and try again.';
  END IF;
  RETURN QUERY INSERT INTO public.membership_payments AS m (user_id, plan, amount_kes) VALUES (_uid, _wanted.plan, _wanted.price_kes)
    RETURNING m.reference, m.amount_kes;
END $$;

-- The badge shows the plan someone has; the colour and effect also come with Blue Verified.
CREATE OR REPLACE FUNCTION public.pixel_badges(_ids uuid[])
RETURNS TABLE(id uuid, plan text, verified boolean, accent text, effect text, name_style text, title text, sky text, blue boolean, cover_video text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, l.plan, p.pixel_verified OR b.blue, CASE WHEN b.blue OR l.level >= 1 THEN p.accent_color END,
      CASE WHEN b.blue OR l.level >= public.effect_level(p.profile_effect) THEN p.profile_effect END, w.name_style, w.title, w.sky,
      b.blue, CASE WHEN b.blue THEN p.cover_video_url END
    FROM public.profiles p
    LEFT JOIN LATERAL (SELECT s.plan, s.level FROM public.memberships m JOIN public.plans s ON s.plan = m.plan WHERE m.user_id = p.id AND m.expires_at > now()) l ON true
    LEFT JOIN LATERAL (SELECT max(x.item_id) FILTER (WHERE x.kind = 'name') AS name_style, max(x.item_id) FILTER (WHERE x.kind = 'title') AS title, max(x.item_id) FILTER (WHERE x.kind = 'sky') AS sky
      FROM public.shop_wearing x WHERE x.user_id = p.id) w ON true
    CROSS JOIN LATERAL (SELECT public.has_blue_verified(p.id) AS blue) b
    WHERE p.id = ANY (_ids[1:200]) AND (l.plan IS NOT NULL OR p.pixel_verified OR b.blue OR coalesce(w.name_style, w.title, w.sky) IS NOT NULL);
$$;

-- ── Shared lists ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.report_table(_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments' WHEN 'community_comment' THEN 'community_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages' WHEN 'page_post' THEN 'page_posts'
    WHEN 'crew' THEN 'crews' WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
    WHEN 'live_stream' THEN 'live_streams' WHEN 'live_replay' THEN 'live_replays' WHEN 'series' THEN 'video_series' WHEN 'live_message' THEN 'live_stream_messages'
  END;
$$;

CREATE OR REPLACE FUNCTION public.report_content(_type text, _id uuid, _reason text, _details text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _owner UUID;
  _copy TEXT;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in to report'; END IF;
  CASE _type
    WHEN 'profile' THEN SELECT id, concat_ws(E'\n', '@' || username, full_name, bio, website) INTO _owner, _copy FROM public.profiles WHERE id = _id;
    WHEN 'post' THEN SELECT user_id, concat_ws(E'\n', caption, array_to_string(poll_options, ' / '), coalesce(video_url, array_to_string(photos, E'\n'), image_url)) INTO _owner, _copy FROM public.posts WHERE id = _id AND public.can_view_post(_id);
    WHEN 'reel' THEN SELECT user_id, concat_ws(E'\n', caption, video_url) INTO _owner, _copy FROM public.reels WHERE id = _id AND public.can_view_reel(_id);
    WHEN 'series' THEN SELECT user_id, concat_ws(E'\n', title, about) INTO _owner, _copy FROM public.video_series WHERE id = _id AND public.can_view_profile(user_id) AND NOT public.users_block_each_other(_uid, user_id);
    WHEN 'story' THEN SELECT user_id, concat_ws(E'\n', caption, coalesce(video_url, image_url)) INTO _owner, _copy FROM public.stories WHERE id = _id AND public.can_view_story(_id);
    WHEN 'comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.comments WHERE id = _id AND public.can_view_post(post_id);
    WHEN 'reel_comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.reel_comments WHERE id = _id AND public.can_view_reel(reel_id);
    WHEN 'community_comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.community_comments WHERE id = _id AND public.can_view_community_post(group_post_id, page_post_id);
    WHEN 'message' THEN SELECT sender_id, content INTO _owner, _copy FROM public.messages WHERE id = _id AND receiver_id = _uid;
    WHEN 'group_message' THEN SELECT m.sender_id, m.content INTO _owner, _copy FROM public.group_messages m
      WHERE m.id = _id AND EXISTS (SELECT 1 FROM public.chat_group_members g WHERE g.group_id = m.group_id AND g.user_id = _uid);
    WHEN 'listing' THEN SELECT seller_id, concat_ws(E'\n', title, description, coalesce(array_to_string(photos, E'\n'), image_url)) INTO _owner, _copy FROM public.marketplace_listings WHERE id = _id;
    WHEN 'job' THEN SELECT poster_id, concat_ws(E'\n', title, company, description, apply_url) INTO _owner, _copy FROM public.job_listings WHERE id = _id;
    WHEN 'fundraiser' THEN SELECT organizer_id, concat_ws(E'\n', title, story, payment_info) INTO _owner, _copy FROM public.fundraisers WHERE id = _id;
    WHEN 'event' THEN SELECT host_id, concat_ws(E'\n', title, description, location, image_url) INTO _owner, _copy FROM public.events WHERE id = _id AND public.can_view_event(_id);
    WHEN 'page' THEN SELECT owner_id, concat_ws(E'\n', name, about, website) INTO _owner, _copy FROM public.pages WHERE id = _id;
    WHEN 'group' THEN SELECT created_by, concat_ws(E'\n', name, description) INTO _owner, _copy FROM public.community_groups WHERE id = _id;
    WHEN 'crew' THEN SELECT l.user_id, c.name INTO _owner, _copy FROM public.crews c JOIN public.crew_members l ON l.crew_id = c.id AND l.leader
      WHERE c.id = _id AND (EXISTS (SELECT 1 FROM public.crew_members m WHERE m.crew_id = _id AND m.user_id = _uid) OR EXISTS (SELECT 1 FROM public.crew_invites i WHERE i.crew_id = _id AND i.user_id = _uid));
    WHEN 'group_post' THEN SELECT p.user_id, concat_ws(E'\n', p.body, array_to_string(p.photos, E'\n')) INTO _owner, _copy FROM public.community_group_posts p
      WHERE p.id = _id AND EXISTS (SELECT 1 FROM public.community_group_members g WHERE g.group_id = p.group_id AND g.user_id = _uid AND g.status = 'active');
    WHEN 'page_post' THEN SELECT author_id, concat_ws(E'\n', body, array_to_string(photos, E'\n')) INTO _owner, _copy FROM public.page_posts WHERE id = _id AND public.can_view_community_post(NULL, _id);
    WHEN 'live_stream' THEN SELECT s.host_id, s.title INTO _owner, _copy FROM public.live_streams s
      WHERE s.id = _id AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = s.host_id);
    WHEN 'live_replay' THEN SELECT r.host_id, concat_ws(E'\n', r.title, (SELECT string_agg(p->>'url', E'\n') FROM jsonb_array_elements(r.parts) p)) INTO _owner, _copy FROM public.live_replays r
      WHERE r.id = _id AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = r.host_id);
    WHEN 'live_message' THEN SELECT m.user_id, m.content INTO _owner, _copy FROM public.live_stream_messages m JOIN public.live_streams s ON s.id = m.stream_id
      WHERE m.id = _id AND (s.host_id = _uid OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = s.host_id));
    ELSE RAISE EXCEPTION 'This can''t be reported';
  END CASE;
  IF _owner IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _owner = _uid THEN RAISE EXCEPTION 'You can''t report yourself'; END IF;
  IF EXISTS (SELECT 1 FROM public.content_reports WHERE reporter_id = _uid AND content_type = _type AND content_id = _id AND status IN ('pending', 'reviewing')) THEN
    RETURN; -- already waiting for review
  END IF;
  IF (SELECT count(*) FROM public.content_reports WHERE reporter_id = _uid AND created_at > now() - INTERVAL '1 hour') >= 30 THEN
    RAISE EXCEPTION 'You''ve sent a lot of reports. Try again in an hour.';
  END IF;
  INSERT INTO public.content_reports (reporter_id, target_user_id, post_id, content_type, content_id, reason, details, snapshot)
  VALUES (_uid, _owner, CASE WHEN _type = 'post' THEN _id END, _type, _id, _reason, left(btrim(coalesce(_details, '')), 1000), left(_copy, 4000));
END $function$;

CREATE OR REPLACE FUNCTION public.personal_tables()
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
    ('video_series', ARRAY['user_id'], true), ('video_dub_uses', ARRAY['user_id'], false),
    ('live_replays', ARRAY['host_id'], true), ('live_streams', ARRAY['host_id'], true), ('live_stream_messages', ARRAY['user_id'], true),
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
    ('chat_poll_votes', ARRAY['user_id'], true), ('chat_timers', ARRAY['user_low_id', 'user_high_id'], false),
    ('profiles', ARRAY['id'], true);
$function$;
