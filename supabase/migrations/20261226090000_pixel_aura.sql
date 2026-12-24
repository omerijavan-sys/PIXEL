-- Aura Seasons: each month people earn Aura when others value what they do. On the 1st (Nairobi time)
-- it starts again from zero, and the stage reached becomes Aura Tokens and a trophy that stay.
-- PIXEL's own, unrelated to Primegram X's Aura. It can't be bought, plans don't change it, and tokens have no cash value.
--
-- Aura is counted from what is there now, not saved up: taking back a like, deleting a post or barring a
-- cheat corrects everyone's Aura by itself. Only finished months are stored.

CREATE TABLE IF NOT EXISTS public.aura_seasons (
  month DATE PRIMARY KEY,
  closed_at TIMESTAMPTZ
);
-- Whether someone shows their Aura and plays in a league. Off until they join.
CREATE TABLE IF NOT EXISTS public.aura_members (
  user_id UUID PRIMARY KEY,
  joined BOOLEAN NOT NULL DEFAULT false,
  barred BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS public.aura_entries (
  month DATE NOT NULL REFERENCES public.aura_seasons(month),
  user_id UUID NOT NULL,
  league INTEGER NOT NULL,
  PRIMARY KEY (month, user_id)
);
CREATE INDEX IF NOT EXISTS aura_entries_league_idx ON public.aura_entries (month, league);
CREATE TABLE IF NOT EXISTS public.aura_results (
  month DATE NOT NULL REFERENCES public.aura_seasons(month),
  user_id UUID NOT NULL,
  aura INTEGER NOT NULL,
  stage TEXT NOT NULL,
  place INTEGER,
  tokens INTEGER NOT NULL,
  PRIMARY KEY (user_id, month)
);
CREATE TABLE IF NOT EXISTS public.aura_gifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  giver_id UUID NOT NULL,
  receiver_id UUID NOT NULL,
  day DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (giver_id, day, receiver_id)
);
CREATE INDEX IF NOT EXISTS aura_gifts_receiver_idx ON public.aura_gifts (receiver_id, created_at);
-- Reached only through the functions below.
ALTER TABLE public.aura_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aura_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aura_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aura_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aura_gifts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.aura_seasons, public.aura_members, public.aura_entries, public.aura_results, public.aura_gifts FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS likes_post_id_idx ON public.likes (post_id);
CREATE INDEX IF NOT EXISTS comments_post_id_idx ON public.comments (post_id);
CREATE INDEX IF NOT EXISTS follows_following_id_idx ON public.follows (following_id);

-- ── Rules ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.aura_day()
RETURNS DATE LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT (now() AT TIME ZONE 'Africa/Nairobi')::date $$;
CREATE OR REPLACE FUNCTION public.aura_month()
RETURNS DATE LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT date_trunc('month', now() AT TIME ZONE 'Africa/Nairobi')::date $$;

CREATE OR REPLACE FUNCTION public.aura_stage(_aura INTEGER)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN _aura >= 400 THEN 'eternal' WHEN _aura >= 150 THEN 'mythic' WHEN _aura >= 50 THEN 'radiant' WHEN _aura >= 15 THEN 'glow' ELSE 'dim' END;
$$;
CREATE OR REPLACE FUNCTION public.aura_stage_tokens(_stage TEXT)
RETURNS INTEGER LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _stage WHEN 'eternal' THEN 200 WHEN 'mythic' THEN 100 WHEN 'radiant' THEN 40 WHEN 'glow' THEN 15 ELSE 0 END;
$$;

-- Whether someone's reactions, comments and gifts count. New logins don't, so extra accounts are slow to help.
-- The age comes from the login: people can edit the date on their own profile.
CREATE OR REPLACE FUNCTION public.aura_counts(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id WHERE u.id = _user_id AND u.created_at < now() - INTERVAL '7 days' AND NOT p.is_deactivated)
    AND NOT public.is_suspended(_user_id) AND NOT public.is_underage(_user_id)
    AND NOT EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = _user_id AND m.barred);
$$;

-- Aura for a month: reaction 1, comment 2 (once per post), new follower 3, given Aura 5.
-- One person can add at most 30 a month to another, so it takes many people, not one busy friend.
CREATE OR REPLACE FUNCTION public.aura_scores(_month DATE, _users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, aura INTEGER, people INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH span AS (SELECT _month::timestamp AT TIME ZONE 'Africa/Nairobi' AS a, (_month + INTERVAL '1 month') AT TIME ZONE 'Africa/Nairobi' AS b),
  events AS (
    SELECT p.user_id AS receiver, l.user_id AS giver, 1 AS points FROM public.likes l JOIN public.posts p ON p.id = l.post_id, span
      WHERE l.created_at >= a AND l.created_at < b AND (_users IS NULL OR p.user_id = ANY (_users))
    UNION ALL SELECT r.user_id, l.user_id, 1 FROM public.reel_likes l JOIN public.reels r ON r.id = l.reel_id, span
      WHERE l.created_at >= a AND l.created_at < b AND (_users IS NULL OR r.user_id = ANY (_users))
    UNION ALL SELECT s.user_id, x.user_id, 1 FROM public.story_reactions x JOIN public.stories s ON s.id = x.story_id, span
      WHERE x.created_at >= a AND x.created_at < b AND (_users IS NULL OR s.user_id = ANY (_users))
    UNION ALL (SELECT DISTINCT ON (c.post_id, c.user_id) p.user_id, c.user_id, 2 FROM public.comments c JOIN public.posts p ON p.id = c.post_id, span
      WHERE c.created_at >= a AND c.created_at < b AND (_users IS NULL OR p.user_id = ANY (_users)))
    UNION ALL (SELECT DISTINCT ON (c.reel_id, c.user_id) r.user_id, c.user_id, 2 FROM public.reel_comments c JOIN public.reels r ON r.id = c.reel_id, span
      WHERE c.created_at >= a AND c.created_at < b AND (_users IS NULL OR r.user_id = ANY (_users)))
    UNION ALL SELECT f.following_id, f.follower_id, 3 FROM public.follows f, span
      WHERE f.created_at >= a AND f.created_at < b AND (_users IS NULL OR f.following_id = ANY (_users))
    UNION ALL SELECT g.receiver_id, g.giver_id, 5 FROM public.aura_gifts g, span
      WHERE g.created_at >= a AND g.created_at < b AND (_users IS NULL OR g.receiver_id = ANY (_users))
  ),
  givers AS MATERIALIZED (SELECT giver FROM (SELECT DISTINCT giver FROM events) d WHERE public.aura_counts(giver)),
  pairs AS (SELECT receiver, giver, least(sum(points), 30) AS points FROM events JOIN givers USING (giver) WHERE receiver <> giver GROUP BY receiver, giver)
  SELECT receiver, sum(points)::integer, count(*)::integer FROM pairs GROUP BY receiver;
$$;

-- Places in one league, best first. People who left, were barred or are suspended aren't in it.
CREATE OR REPLACE FUNCTION public.aura_standings(_month DATE, _league INTEGER DEFAULT NULL)
RETURNS TABLE (user_id UUID, league INTEGER, aura INTEGER, place INTEGER, size INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH players AS MATERIALIZED (
    SELECT e.user_id, e.league FROM public.aura_entries e JOIN public.aura_members m ON m.user_id = e.user_id AND m.joined AND NOT m.barred
      JOIN public.profiles p ON p.id = e.user_id AND NOT p.is_deactivated
      WHERE e.month = _month AND (_league IS NULL OR e.league = _league) AND NOT public.is_suspended(e.user_id)
  ), scores AS (SELECT * FROM public.aura_scores(_month, (SELECT array_agg(players.user_id) FROM players)))
  SELECT p.user_id, p.league, coalesce(s.aura, 0), (rank() OVER (PARTITION BY p.league ORDER BY coalesce(s.aura, 0) DESC))::integer, (count(*) OVER (PARTITION BY p.league))::integer
    FROM players p LEFT JOIN scores s ON s.user_id = p.user_id;
$$;

-- ── Turning the month ───────────────────────────────────────────────────
-- There is no scheduler: the first person to look at Aura in a new month closes the old one and opens the new.
CREATE OR REPLACE FUNCTION public.aura_turn()
RETURNS DATE LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _now DATE := public.aura_month();
  _old DATE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.aura_seasons WHERE month = _now) THEN RETURN _now; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('aura_turn', 0));
  IF EXISTS (SELECT 1 FROM public.aura_seasons WHERE month = _now) THEN RETURN _now; END IF;

  FOR _old IN SELECT month FROM public.aura_seasons WHERE closed_at IS NULL ORDER BY month LOOP
    WITH places AS (SELECT * FROM public.aura_standings(_old)),
    earned AS (
      SELECT s.user_id, s.aura, public.aura_stage(s.aura) AS stage, CASE WHEN p.size >= 5 THEN p.place END AS place
        FROM public.aura_scores(_old) s LEFT JOIN places p ON p.user_id = s.user_id
        WHERE public.aura_stage(s.aura) <> 'dim'
          AND EXISTS (SELECT 1 FROM public.profiles x WHERE x.id = s.user_id AND NOT x.is_deactivated) AND NOT public.is_suspended(s.user_id)
          AND NOT EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = s.user_id AND m.barred)
    ), saved AS (
      INSERT INTO public.aura_results (month, user_id, aura, stage, place, tokens)
        SELECT _old, e.user_id, e.aura, e.stage, e.place,
          public.aura_stage_tokens(e.stage) + CASE e.place WHEN 1 THEN 50 WHEN 2 THEN 30 WHEN 3 THEN 20 ELSE 0 END
        FROM earned e ON CONFLICT DO NOTHING RETURNING *
    )
    INSERT INTO public.notifications (user_id, type, title, body)
      SELECT r.user_id, 'aura', 'You finished ' || to_char(_old, 'FMMonth') || ' at ' || initcap(r.stage),
        r.tokens || ' Aura Tokens are yours to keep' || CASE WHEN r.place <= 3 THEN ', with number ' || r.place || ' in your league' ELSE '' END || '. A new season has started.'
      FROM saved r;
    UPDATE public.aura_seasons SET closed_at = now() WHERE month = _old;
  END LOOP;

  INSERT INTO public.aura_seasons (month) VALUES (_now);
  -- People meet others who did about as well last time.
  INSERT INTO public.aura_entries (month, user_id, league)
    SELECT _now, m.user_id, ((row_number() OVER (ORDER BY r.aura DESC NULLS LAST, m.user_id) - 1) / 20 + 1)::integer
    FROM public.aura_members m
    LEFT JOIN LATERAL (SELECT x.aura FROM public.aura_results x WHERE x.user_id = m.user_id ORDER BY x.month DESC LIMIT 1) r ON true
    WHERE m.joined AND NOT m.barred;
  RETURN _now;
END $$;

-- ── For members ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_aura_joined(_joined BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _month DATE;
  _league INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() OR NOT public.can_participate() OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _uid) THEN
    RAISE EXCEPTION 'Sign in to join' USING ERRCODE = '42501';
  END IF;
  _month := public.aura_turn();
  INSERT INTO public.aura_members (user_id, joined) VALUES (_uid, _joined) ON CONFLICT (user_id) DO UPDATE SET joined = EXCLUDED.joined;
  IF NOT _joined THEN RETURN; END IF;
  -- Leaving and coming back keeps the same league, so nobody can go looking for an easier one.
  PERFORM pg_advisory_xact_lock(hashtextextended('aura_league', 0));
  IF EXISTS (SELECT 1 FROM public.aura_entries WHERE month = _month AND user_id = _uid) THEN RETURN; END IF;
  SELECT e.league + CASE WHEN count(*) >= 20 THEN 1 ELSE 0 END INTO _league FROM public.aura_entries e WHERE e.month = _month GROUP BY e.league ORDER BY e.league DESC LIMIT 1;
  INSERT INTO public.aura_entries (month, user_id, league) VALUES (_month, _uid, coalesce(_league, 1));
END $$;

CREATE OR REPLACE FUNCTION public.give_aura(_to UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _used INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in to give Aura' USING ERRCODE = '42501'; END IF;
  IF _to = _uid THEN RAISE EXCEPTION 'You can''t give Aura to yourself'; END IF;
  IF EXISTS (SELECT 1 FROM public.aura_members WHERE user_id = _uid AND barred) THEN RAISE EXCEPTION 'You were taken out of Aura Seasons'; END IF;
  IF NOT public.aura_counts(_uid) THEN RAISE EXCEPTION 'You can give Aura once your account is a week old'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _to AND NOT is_deactivated) OR public.is_suspended(_to) OR public.users_block_each_other(_uid, _to) THEN
    RAISE EXCEPTION 'You can''t give Aura to this person';
  END IF;
  PERFORM public.aura_turn();
  PERFORM pg_advisory_xact_lock(hashtextextended('aura_gift:' || _uid, 0));
  SELECT count(*) INTO _used FROM public.aura_gifts WHERE giver_id = _uid AND day = public.aura_day();
  IF EXISTS (SELECT 1 FROM public.aura_gifts WHERE giver_id = _uid AND day = public.aura_day() AND receiver_id = _to) THEN
    RAISE EXCEPTION 'You already gave them Aura today';
  END IF;
  IF _used >= 3 THEN RAISE EXCEPTION 'You''ve given all 3 today. Come back tomorrow.'; END IF;
  INSERT INTO public.aura_gifts (giver_id, receiver_id, day) VALUES (_uid, _to, public.aura_day());
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body)
    SELECT _to, _uid, 'aura', '@' || p.username || ' gave you Aura', 'They think you deserve some extra glow.' FROM public.profiles p WHERE p.id = _uid;
  RETURN 2 - _used;
END $$;

CREATE OR REPLACE FUNCTION public.my_aura()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _month DATE;
  _me public.aura_members;
  _score RECORD;
  _league INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  _month := public.aura_turn();
  SELECT * INTO _me FROM public.aura_members WHERE user_id = _uid;
  SELECT * INTO _score FROM public.aura_scores(_month, ARRAY[_uid]);
  IF _me.joined AND NOT _me.barred THEN SELECT league INTO _league FROM public.aura_entries WHERE month = _month AND user_id = _uid; END IF;
  RETURN jsonb_build_object(
    'month', _month,
    'ends_at', (_month + INTERVAL '1 month') AT TIME ZONE 'Africa/Nairobi',
    'joined', coalesce(_me.joined, false), 'barred', coalesce(_me.barred, false),
    'aura', coalesce(_score.aura, 0), 'people', coalesce(_score.people, 0), 'stage', public.aura_stage(coalesce(_score.aura, 0)),
    'gifts_left', CASE WHEN public.aura_counts(_uid) THEN 3 - (SELECT count(*) FROM public.aura_gifts WHERE giver_id = _uid AND day = public.aura_day()) ELSE 0 END,
    'can_give', public.aura_counts(_uid),
    'tokens', (SELECT coalesce(sum(tokens), 0) FROM public.aura_results WHERE user_id = _uid),
    'trophies', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', r.month, 'stage', r.stage, 'aura', r.aura, 'place', r.place, 'tokens', r.tokens) ORDER BY r.month DESC), '[]') FROM public.aura_results r WHERE r.user_id = _uid),
    'league', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'aura', s.aura, 'stage', public.aura_stage(s.aura), 'place', s.place) ORDER BY s.place, p.username), '[]')
      FROM public.aura_standings(_month, _league) s JOIN public.profiles p ON p.id = s.user_id
      WHERE _league IS NOT NULL AND NOT public.users_block_each_other(_uid, p.id)));
END $$;

-- What others see on a profile: nothing until that person joins.
CREATE OR REPLACE FUNCTION public.profile_aura(_user_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('aura', s.aura, 'stage', public.aura_stage(s.aura),
      'trophies', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', r.month, 'stage', r.stage, 'place', r.place) ORDER BY r.month DESC), '[]') FROM public.aura_results r WHERE r.user_id = _user_id))
    FROM (SELECT coalesce((SELECT aura FROM public.aura_scores(public.aura_month(), ARRAY[_user_id])), 0) AS aura) s
    WHERE auth.uid() IS NOT NULL AND public.can_view_profile(_user_id)
      AND EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = _user_id AND m.joined AND NOT m.barred);
$$;

-- ── Admin ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.team_aura()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _month DATE;
BEGIN
  PERFORM public.assert_team(2);
  _month := public.aura_turn();
  RETURN jsonb_build_object('month', _month,
    'joined', (SELECT count(*) FROM public.aura_members WHERE joined AND NOT barred),
    'gifts', (SELECT count(*) FROM public.aura_gifts WHERE created_at >= _month::timestamp AT TIME ZONE 'Africa/Nairobi'),
    'tokens', (SELECT coalesce(sum(tokens), 0) FROM public.aura_results),
    'top', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.aura DESC), '[]') FROM (
      SELECT p.id, p.username, p.full_name, p.avatar_url, s.aura, s.people, public.aura_stage(s.aura) AS stage
      FROM public.aura_scores(_month) s JOIN public.profiles p ON p.id = s.user_id
      WHERE NOT EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = p.id AND m.barred) ORDER BY s.aura DESC LIMIT 30) t),
    'barred', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'full_name', p.full_name, 'avatar_url', p.avatar_url)), '[]')
      FROM public.aura_members m JOIN public.profiles p ON p.id = m.user_id WHERE m.barred));
END $$;

CREATE OR REPLACE FUNCTION public.team_bar_aura(_user_id UUID, _barred BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id) THEN RAISE EXCEPTION 'This account no longer exists'; END IF;
  IF _barred IS NOT DISTINCT FROM coalesce((SELECT barred FROM public.aura_members WHERE user_id = _user_id), false) THEN RETURN; END IF;
  INSERT INTO public.aura_members (user_id, barred) VALUES (_user_id, _barred) ON CONFLICT (user_id) DO UPDATE SET barred = EXCLUDED.barred;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action) VALUES (auth.uid(), _user_id, CASE WHEN _barred THEN 'bar_aura' ELSE 'unbar_aura' END);
  INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'aura',
    CASE WHEN _barred THEN 'You were taken out of Aura Seasons' ELSE 'You''re back in Aura Seasons' END,
    CASE WHEN _barred THEN 'Your Aura looked unfair to the PIXEL team. Contact support if you think this is a mistake.' ELSE 'Your Aura counts again.' END);
END $$;

REVOKE ALL ON FUNCTION public.aura_day(), public.aura_month(), public.aura_stage(INTEGER), public.aura_stage_tokens(TEXT), public.aura_counts(UUID), public.aura_scores(DATE, UUID[]),
  public.aura_standings(DATE, INTEGER), public.aura_turn(), public.set_aura_joined(BOOLEAN), public.give_aura(UUID), public.my_aura(), public.profile_aura(UUID),
  public.team_aura(), public.team_bar_aura(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_aura_joined(BOOLEAN), public.give_aura(UUID), public.my_aura(), public.profile_aura(UUID), public.team_aura(), public.team_bar_aura(UUID, BOOLEAN) TO authenticated;

-- Data export and account deletion include Aura. Who gave you Aura isn't in your export, because it is about them too.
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
    ('live_streams', ARRAY['host_id'], true), ('live_stream_messages', ARRAY['user_id'], true),
    ('live_stream_viewers', ARRAY['viewer_id'], true), ('live_stream_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('playlists', ARRAY['user_id'], true), ('wallets', ARRAY['user_id'], true), ('push_subscriptions', ARRAY['user_id'], false),
    ('pixel_verification_requests', ARRAY['user_id'], true), ('admin_users', ARRAY['user_id'], false),
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('birthdays', ARRAY['user_id'], true), ('sign_in_checks', ARRAY['user_id'], false),
    ('memberships', ARRAY['user_id'], true), ('membership_payments', ARRAY['user_id'], true),
    ('aura_members', ARRAY['user_id'], true), ('aura_entries', ARRAY['user_id'], true), ('aura_results', ARRAY['user_id'], true), ('aura_gifts', ARRAY['giver_id', 'receiver_id'], false),
    ('profiles', ARRAY['id'], true);
$function$;
