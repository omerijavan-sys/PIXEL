-- The token shop, crews and the season recap.
-- Every item has a fixed price in Aura Tokens: nothing is random, sold for money or passed to someone else.

-- ── Shop ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.shop_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('name', 'title', 'sky')),
  price INTEGER NOT NULL CHECK (price > 0)
);
-- The words and colours for each are in src/lib/shop.ts.
INSERT INTO public.shop_items (id, kind, price) VALUES
  ('title-kind', 'title', 15), ('title-night', 'title', 15), ('title-maker', 'title', 15), ('title-main', 'title', 25), ('title-legend', 'title', 40), ('title-glow', 'title', 60),
  ('name-ember', 'name', 40), ('name-ocean', 'name', 40), ('name-bloom', 'name', 40), ('name-aurora', 'name', 90), ('name-gold', 'name', 200),
  ('sky-dusk', 'sky', 75), ('sky-deep', 'sky', 75), ('sky-galaxy', 'sky', 150) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.shop_owned (
  user_id UUID NOT NULL,
  item_id TEXT NOT NULL REFERENCES public.shop_items(id),
  price INTEGER NOT NULL,
  bought_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE IF NOT EXISTS public.shop_wearing (
  user_id UUID NOT NULL,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  PRIMARY KEY (user_id, kind),
  FOREIGN KEY (user_id, item_id) REFERENCES public.shop_owned(user_id, item_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS public.token_gifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS token_gifts_user_idx ON public.token_gifts (user_id);

-- ── Crews ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.crews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 3 AND 24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crews_name_idx ON public.crews (lower(name));
CREATE TABLE IF NOT EXISTS public.crew_members (
  user_id UUID PRIMARY KEY,
  crew_id UUID NOT NULL REFERENCES public.crews(id) ON DELETE CASCADE,
  leader BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crew_members_crew_idx ON public.crew_members (crew_id);
CREATE TABLE IF NOT EXISTS public.crew_invites (
  crew_id UUID NOT NULL REFERENCES public.crews(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  invited_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, crew_id)
);
ALTER TABLE public.aura_results ADD COLUMN IF NOT EXISTS crew TEXT;

-- Reached only through the functions below.
ALTER TABLE public.shop_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_owned ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_wearing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crew_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_items, public.shop_owned, public.shop_wearing, public.token_gifts, public.crews, public.crew_members, public.crew_invites FROM PUBLIC, anon, authenticated;

-- However someone goes (leaving, being removed, deleting their account), the crew gets a new leader, or ends when empty.
CREATE OR REPLACE FUNCTION public.crew_member_gone()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.crew_members WHERE crew_id = OLD.crew_id) THEN
    DELETE FROM public.crews WHERE id = OLD.crew_id;
  ELSIF OLD.leader THEN
    UPDATE public.crew_members SET leader = true
      WHERE user_id = (SELECT user_id FROM public.crew_members WHERE crew_id = OLD.crew_id ORDER BY joined_at, user_id LIMIT 1);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS crew_member_gone ON public.crew_members;
CREATE TRIGGER crew_member_gone AFTER DELETE ON public.crew_members FOR EACH ROW EXECUTE FUNCTION public.crew_member_gone();

-- ── Counting ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.aura_tokens(_user_id UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT ((SELECT coalesce(sum(tokens), 0) FROM public.aura_results WHERE user_id = _user_id) + (SELECT coalesce(sum(amount), 0) FROM public.token_gifts WHERE user_id = _user_id)
    - (SELECT coalesce(sum(price), 0) FROM public.shop_owned WHERE user_id = _user_id))::integer;
$$;

-- Everything that gives Aura in a month: reaction 1, comment 2 (once per post), new follower 3, given Aura 5.
CREATE OR REPLACE FUNCTION public.aura_events(_month DATE, _users UUID[] DEFAULT NULL)
RETURNS TABLE (receiver UUID, giver UUID, points INTEGER, kind TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH span AS (SELECT _month::timestamp AT TIME ZONE 'Africa/Nairobi' AS a, (_month + INTERVAL '1 month') AT TIME ZONE 'Africa/Nairobi' AS b)
    SELECT p.user_id AS receiver, l.user_id AS giver, 1 AS points, 'reaction' AS kind FROM public.likes l JOIN public.posts p ON p.id = l.post_id, span
      WHERE l.created_at >= a AND l.created_at < b AND (_users IS NULL OR p.user_id = ANY (_users))
    UNION ALL SELECT r.user_id, l.user_id, 1, 'reaction' FROM public.reel_likes l JOIN public.reels r ON r.id = l.reel_id, span
      WHERE l.created_at >= a AND l.created_at < b AND (_users IS NULL OR r.user_id = ANY (_users))
    UNION ALL SELECT s.user_id, x.user_id, 1, 'reaction' FROM public.story_reactions x JOIN public.stories s ON s.id = x.story_id, span
      WHERE x.created_at >= a AND x.created_at < b AND (_users IS NULL OR s.user_id = ANY (_users))
    UNION ALL (SELECT DISTINCT ON (c.post_id, c.user_id) p.user_id, c.user_id, 2, 'comment' FROM public.comments c JOIN public.posts p ON p.id = c.post_id, span
      WHERE c.created_at >= a AND c.created_at < b AND (_users IS NULL OR p.user_id = ANY (_users)))
    UNION ALL (SELECT DISTINCT ON (c.reel_id, c.user_id) r.user_id, c.user_id, 2, 'comment' FROM public.reel_comments c JOIN public.reels r ON r.id = c.reel_id, span
      WHERE c.created_at >= a AND c.created_at < b AND (_users IS NULL OR r.user_id = ANY (_users)))
    UNION ALL SELECT f.following_id, f.follower_id, 3, 'follow' FROM public.follows f, span
      WHERE f.created_at >= a AND f.created_at < b AND (_users IS NULL OR f.following_id = ANY (_users))
    UNION ALL SELECT g.receiver_id, g.giver_id, 5, 'gift' FROM public.aura_gifts g, span
      WHERE g.created_at >= a AND g.created_at < b AND (_users IS NULL OR g.receiver_id = ANY (_users));
$$;
-- One person can add at most 30 a month to another.
CREATE OR REPLACE FUNCTION public.aura_scores(_month DATE, _users UUID[] DEFAULT NULL)
RETURNS TABLE (user_id UUID, aura INTEGER, people INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH events AS MATERIALIZED (SELECT * FROM public.aura_events(_month, _users) WHERE receiver <> giver),
  givers AS MATERIALIZED (SELECT giver FROM (SELECT DISTINCT giver FROM events) d WHERE public.aura_counts(giver)),
  pairs AS (SELECT receiver, giver, least(sum(points), 30) AS points FROM events JOIN givers USING (giver) GROUP BY receiver, giver)
  SELECT receiver, sum(points)::integer, count(*)::integer FROM pairs GROUP BY receiver;
$$;
CREATE OR REPLACE FUNCTION public.crew_bonus(_total INTEGER)
RETURNS INTEGER LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN _total >= 600 THEN 60 WHEN _total >= 200 THEN 25 WHEN _total >= 60 THEN 10 ELSE 0 END;
$$;

-- Who counts for their crew this month, and what it brings them. A crew needs 3 people who joined the season
-- and were in the crew 3 days before the month ends, so nobody hops onto a winning crew on the last night.
CREATE OR REPLACE FUNCTION public.crew_standings(_month DATE, _crew UUID DEFAULT NULL)
RETURNS TABLE (user_id UUID, crew_id UUID, name TEXT, aura INTEGER, total INTEGER, bonus INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH players AS MATERIALIZED (
    SELECT m.user_id, m.crew_id FROM public.crew_members m JOIN public.aura_members a ON a.user_id = m.user_id AND a.joined AND NOT a.barred
      JOIN public.profiles p ON p.id = m.user_id AND NOT p.is_deactivated
      WHERE (_crew IS NULL OR m.crew_id = _crew) AND NOT public.is_suspended(m.user_id)
        AND m.joined_at < (_month + INTERVAL '1 month' - INTERVAL '3 days') AT TIME ZONE 'Africa/Nairobi'
  ), scores AS (SELECT * FROM public.aura_scores(_month, (SELECT coalesce(array_agg(players.user_id), '{}') FROM players))),
  sums AS (SELECT p.*, coalesce(s.aura, 0) AS aura, (sum(coalesce(s.aura, 0)) OVER (PARTITION BY p.crew_id))::integer AS total, count(*) OVER (PARTITION BY p.crew_id) AS size
    FROM players p LEFT JOIN scores s ON s.user_id = p.user_id)
  SELECT x.user_id, x.crew_id, c.name, x.aura, x.total, CASE WHEN x.size >= 3 THEN public.crew_bonus(x.total) ELSE 0 END FROM sums x JOIN public.crews c ON c.id = x.crew_id;
$$;

-- As before, now with the crew's bonus for those who reached Glow themselves.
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
    crews AS (SELECT * FROM public.crew_standings(_old)),
    earned AS (
      SELECT s.user_id, s.aura, public.aura_stage(s.aura) AS stage, CASE WHEN p.size >= 5 THEN p.place END AS place
        FROM public.aura_scores(_old) s LEFT JOIN places p ON p.user_id = s.user_id
        WHERE public.aura_stage(s.aura) <> 'dim'
          AND EXISTS (SELECT 1 FROM public.profiles x WHERE x.id = s.user_id AND NOT x.is_deactivated) AND NOT public.is_suspended(s.user_id)
          AND NOT EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = s.user_id AND m.barred)
    ), saved AS (
      INSERT INTO public.aura_results (month, user_id, aura, stage, place, tokens, crew)
        SELECT _old, e.user_id, e.aura, e.stage, e.place,
          public.aura_stage_tokens(e.stage) + CASE e.place WHEN 1 THEN 50 WHEN 2 THEN 30 WHEN 3 THEN 20 ELSE 0 END + coalesce(c.bonus, 0), c.name
        FROM earned e LEFT JOIN crews c ON c.user_id = e.user_id ON CONFLICT DO NOTHING RETURNING *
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
    'tokens', public.aura_tokens(_uid),
    'trophies', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', r.month, 'stage', r.stage, 'aura', r.aura, 'place', r.place, 'tokens', r.tokens) ORDER BY r.month DESC), '[]') FROM public.aura_results r WHERE r.user_id = _uid),
    'league', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'aura', s.aura, 'stage', public.aura_stage(s.aura), 'place', s.place) ORDER BY s.place, p.username), '[]')
      FROM public.aura_standings(_month, _league) s JOIN public.profiles p ON p.id = s.user_id
      WHERE _league IS NOT NULL AND NOT public.users_block_each_other(_uid, p.id)));
END $$;
CREATE OR REPLACE FUNCTION public.profile_aura(_user_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('aura', s.aura, 'stage', public.aura_stage(s.aura),
      'crew', (SELECT c.name FROM public.crew_members m JOIN public.crews c ON c.id = m.crew_id WHERE m.user_id = _user_id),
      'trophies', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', r.month, 'stage', r.stage, 'place', r.place) ORDER BY r.month DESC), '[]') FROM public.aura_results r WHERE r.user_id = _user_id))
    FROM (SELECT coalesce((SELECT aura FROM public.aura_scores(public.aura_month(), ARRAY[_user_id])), 0) AS aura) s
    WHERE auth.uid() IS NOT NULL AND public.can_view_profile(_user_id)
      AND EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = _user_id AND m.joined AND NOT m.barred);
$$;
-- ── Shop, for members ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.my_shop()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  PERFORM public.aura_turn();
  RETURN jsonb_build_object('tokens', public.aura_tokens(_uid),
    'items', (SELECT jsonb_agg(jsonb_build_object('id', i.id, 'price', i.price, 'owned', o.user_id IS NOT NULL, 'wearing', w.user_id IS NOT NULL) ORDER BY i.price, i.id)
      FROM public.shop_items i LEFT JOIN public.shop_owned o ON o.item_id = i.id AND o.user_id = _uid LEFT JOIN public.shop_wearing w ON w.item_id = i.id AND w.user_id = _uid));
END $$;

-- Wears something you own, or takes it off.
CREATE OR REPLACE FUNCTION public.wear_item(_item TEXT, _on BOOLEAN DEFAULT true)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT _on THEN DELETE FROM public.shop_wearing WHERE user_id = _uid AND item_id = _item; RETURN; END IF;
  INSERT INTO public.shop_wearing (user_id, kind, item_id)
    SELECT _uid, i.kind, i.id FROM public.shop_items i JOIN public.shop_owned o ON o.item_id = i.id AND o.user_id = _uid WHERE i.id = _item
    ON CONFLICT (user_id, kind) DO UPDATE SET item_id = EXCLUDED.item_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'You don''t have this yet'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.buy_item(_item TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _price INTEGER;
  _tokens INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT price INTO _price FROM public.shop_items WHERE id = _item;
  IF NOT FOUND THEN RAISE EXCEPTION 'This isn''t in the shop'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tokens:' || _uid, 0)); -- two taps at once must not spend the same tokens
  IF EXISTS (SELECT 1 FROM public.shop_owned WHERE user_id = _uid AND item_id = _item) THEN RAISE EXCEPTION 'You already have this'; END IF;
  _tokens := public.aura_tokens(_uid);
  IF _tokens < _price THEN RAISE EXCEPTION 'You need % more tokens', _price - _tokens; END IF;
  INSERT INTO public.shop_owned (user_id, item_id, price) VALUES (_uid, _item, _price);
  PERFORM public.wear_item(_item);
END $$;

DROP FUNCTION IF EXISTS public.pixel_badges(UUID[]);
CREATE FUNCTION public.pixel_badges(_ids UUID[])
RETURNS TABLE (id UUID, plan TEXT, verified BOOLEAN, accent TEXT, effect TEXT, name_style TEXT, title TEXT, sky TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, l.plan, p.pixel_verified, CASE WHEN l.level >= 1 THEN p.accent_color END,
      CASE WHEN l.level >= public.effect_level(p.profile_effect) THEN p.profile_effect END, w.name_style, w.title, w.sky
    FROM public.profiles p
    LEFT JOIN LATERAL (SELECT s.plan, s.level FROM public.memberships m JOIN public.plans s ON s.plan = m.plan WHERE m.user_id = p.id AND m.expires_at > now()) l ON true
    LEFT JOIN LATERAL (SELECT max(x.item_id) FILTER (WHERE x.kind = 'name') AS name_style, max(x.item_id) FILTER (WHERE x.kind = 'title') AS title, max(x.item_id) FILTER (WHERE x.kind = 'sky') AS sky
      FROM public.shop_wearing x WHERE x.user_id = p.id) w ON true
    WHERE p.id = ANY (_ids[1:200]) AND (l.plan IS NOT NULL OR p.pixel_verified OR coalesce(w.name_style, w.title, w.sky) IS NOT NULL);
$$;

-- ── Crews, for members ──────────────────────────────────────────────────
-- Signed in, taking part, and in the season (crews show each other's Aura). Also turns the month, so
-- a change made on the 1st can't touch last month's result.
CREATE OR REPLACE FUNCTION public.assert_crew_ready(_joined BOOLEAN DEFAULT true)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  PERFORM public.aura_turn();
  IF _joined AND NOT EXISTS (SELECT 1 FROM public.aura_members WHERE user_id = auth.uid() AND joined AND NOT barred) THEN RAISE EXCEPTION 'Join the Aura Season first'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('crews', 0));
  RETURN auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.create_crew(_name TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := public.assert_crew_ready();
  _clean TEXT := btrim(regexp_replace(coalesce(_name, ''), '\s+', ' ', 'g'));
  _crew UUID;
BEGIN
  IF char_length(_clean) NOT BETWEEN 3 AND 24 THEN RAISE EXCEPTION 'Use 3 to 24 characters'; END IF;
  IF EXISTS (SELECT 1 FROM public.crew_members WHERE user_id = _uid) THEN RAISE EXCEPTION 'You''re already in a crew'; END IF;
  IF EXISTS (SELECT 1 FROM public.crews WHERE lower(name) = lower(_clean)) THEN RAISE EXCEPTION 'That name is taken'; END IF;
  INSERT INTO public.crews (name) VALUES (_clean) RETURNING id INTO _crew;
  INSERT INTO public.crew_members (user_id, crew_id, leader) VALUES (_uid, _crew, true);
END $$;

-- Friends, and people who follow each other, who can still join a crew.
CREATE OR REPLACE FUNCTION public.crew_candidates(_uid UUID)
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id FROM public.profiles p WHERE p.id IN (
      SELECT CASE WHEN user_low_id = _uid THEN user_high_id ELSE user_low_id END FROM public.friendships WHERE _uid IN (user_low_id, user_high_id)
      UNION SELECT a.following_id FROM public.follows a JOIN public.follows b ON b.follower_id = a.following_id AND b.following_id = _uid WHERE a.follower_id = _uid)
    AND p.id <> _uid AND NOT p.is_deactivated AND NOT public.is_suspended(p.id) AND NOT public.users_block_each_other(_uid, p.id);
$$;

CREATE OR REPLACE FUNCTION public.invite_to_crew(_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := public.assert_crew_ready();
  _crew public.crews;
BEGIN
  SELECT c.* INTO _crew FROM public.crews c JOIN public.crew_members m ON m.crew_id = c.id WHERE m.user_id = _uid AND m.leader;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the crew''s leader can invite people'; END IF;
  IF _user_id IS NULL OR _user_id NOT IN (SELECT public.crew_candidates(_uid)) THEN
    RAISE EXCEPTION 'You can only invite friends, or people you follow who follow you back';
  END IF;
  IF EXISTS (SELECT 1 FROM public.crew_members WHERE user_id = _user_id) THEN RAISE EXCEPTION 'They''re already in a crew'; END IF;
  IF (SELECT count(*) FROM public.crew_members WHERE crew_id = _crew.id) + (SELECT count(*) FROM public.crew_invites WHERE crew_id = _crew.id) >= 8 THEN
    RAISE EXCEPTION 'A crew has room for 8, counting invites';
  END IF;
  INSERT INTO public.crew_invites (crew_id, user_id, invited_by) VALUES (_crew.id, _user_id, _uid) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  -- One notice a day at most, however often someone is invited and removed again.
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = _user_id AND from_user_id = _uid AND type = 'crew' AND created_at > now() - INTERVAL '1 day') THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body)
      SELECT _user_id, _uid, 'crew', '@' || p.username || ' invited you to their crew', _crew.name FROM public.profiles p WHERE p.id = _uid;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.answer_crew_invite(_crew UUID, _accept BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := public.assert_crew_ready(_accept);
BEGIN
  IF _accept AND EXISTS (SELECT 1 FROM public.crew_members WHERE user_id = _uid) THEN RAISE EXCEPTION 'Leave your crew first'; END IF;
  DELETE FROM public.crew_invites WHERE crew_id = _crew AND user_id = _uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invite is no longer open'; END IF;
  IF NOT _accept THEN RETURN; END IF;
  INSERT INTO public.crew_members (user_id, crew_id) VALUES (_uid, _crew);
  DELETE FROM public.crew_invites WHERE user_id = _uid;
END $$;

-- Leaves the crew. The leader can also remove someone, or take back an invite.
CREATE OR REPLACE FUNCTION public.leave_crew(_user_id UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := public.assert_crew_ready(false);
  _crew UUID;
BEGIN
  IF _user_id IS NULL OR _user_id = _uid THEN DELETE FROM public.crew_members WHERE user_id = _uid; RETURN; END IF;
  SELECT crew_id INTO _crew FROM public.crew_members WHERE user_id = _uid AND leader;
  IF _crew IS NULL THEN RAISE EXCEPTION 'Only the crew''s leader can do this'; END IF;
  DELETE FROM public.crew_invites WHERE crew_id = _crew AND user_id = _user_id;
  DELETE FROM public.crew_members WHERE crew_id = _crew AND user_id = _user_id;
END $$;

CREATE OR REPLACE FUNCTION public.my_crew()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _month DATE;
  _mine public.crew_members;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  _month := public.aura_turn();
  SELECT * INTO _mine FROM public.crew_members WHERE user_id = _uid;
  RETURN jsonb_build_object(
    'joined', EXISTS (SELECT 1 FROM public.aura_members WHERE user_id = _uid AND joined AND NOT barred),
    'leader', coalesce(_mine.leader, false),
    'crew', (SELECT jsonb_build_object('id', c.id, 'name', c.name, 'total', coalesce((SELECT max(s.total) FROM public.crew_standings(_month, c.id) s), 0),
        'bonus', coalesce((SELECT max(s.bonus) FROM public.crew_standings(_month, c.id) s), 0),
        'members', (SELECT jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'leader', m.leader, 'aura', s.aura) ORDER BY s.aura DESC NULLS LAST, p.username)
          FROM public.crew_members m JOIN public.profiles p ON p.id = m.user_id LEFT JOIN public.crew_standings(_month, c.id) s ON s.user_id = m.user_id WHERE m.crew_id = c.id),
        'invited', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url)), '[]') FROM public.crew_invites i JOIN public.profiles p ON p.id = i.user_id WHERE i.crew_id = c.id))
      FROM public.crews c WHERE c.id = _mine.crew_id),
    'invites', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'from', p.username) ORDER BY i.created_at DESC), '[]')
      FROM public.crew_invites i JOIN public.crews c ON c.id = i.crew_id JOIN public.profiles p ON p.id = i.invited_by WHERE i.user_id = _uid AND NOT public.users_block_each_other(_uid, i.invited_by)),
    'friends', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) ORDER BY p.username), '[]')
      FROM public.crew_candidates(_uid) f(id) JOIN public.profiles p ON p.id = f.id
      WHERE _mine.leader
        AND NOT EXISTS (SELECT 1 FROM public.crew_members m WHERE m.user_id = p.id) AND NOT EXISTS (SELECT 1 FROM public.crew_invites i WHERE i.user_id = p.id AND i.crew_id = _mine.crew_id)));
END $$;

-- ── Recap ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.my_recap(_month DATE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _now DATE;
  _score RECORD;
  _result public.aura_results;
  _from TIMESTAMPTZ := _month::timestamp AT TIME ZONE 'Africa/Nairobi';
  _to TIMESTAMPTZ := (_month + INTERVAL '1 month') AT TIME ZONE 'Africa/Nairobi';
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  _now := public.aura_turn();
  IF NOT EXISTS (SELECT 1 FROM public.aura_seasons WHERE month = _month) THEN RAISE EXCEPTION 'There was no season that month'; END IF;
  SELECT * INTO _score FROM public.aura_scores(_month, ARRAY[_uid]);
  SELECT * INTO _result FROM public.aura_results WHERE user_id = _uid AND month = _month;
  RETURN (SELECT jsonb_build_object('month', _month, 'done', _month < _now,
      'aura', coalesce(_result.aura, _score.aura, 0), 'stage', coalesce(_result.stage, public.aura_stage(coalesce(_score.aura, 0))),
      'place', _result.place, 'tokens', _result.tokens, 'crew', _result.crew, 'people', coalesce(_score.people, 0),
      'posts', (SELECT count(*) FROM public.posts WHERE user_id = _uid AND created_at >= _from AND created_at < least(_to, now()))
        + (SELECT count(*) FROM public.reels WHERE user_id = _uid AND created_at >= _from AND created_at < _to),
      'reactions', count(*) FILTER (WHERE e.kind = 'reaction'), 'comments', count(*) FILTER (WHERE e.kind = 'comment'),
      'followers', count(*) FILTER (WHERE e.kind = 'follow'), 'gifts', count(*) FILTER (WHERE e.kind = 'gift'),
      'supporters', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'username', t.username, 'avatar_url', t.avatar_url) ORDER BY t.points DESC, t.username), '[]') FROM (
        SELECT p.id, p.username, p.avatar_url, sum(x.points) AS points FROM public.aura_events(_month, ARRAY[_uid]) x JOIN public.profiles p ON p.id = x.giver
        WHERE x.giver <> _uid AND public.aura_counts(x.giver) AND NOT public.users_block_each_other(_uid, x.giver) GROUP BY p.id ORDER BY 4 DESC, p.username LIMIT 3) t))
    FROM public.aura_events(_month, ARRAY[_uid]) e WHERE e.giver <> _uid);
END $$;

-- ── Reports and admin ───────────────────────────────────────────────────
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
    WHEN 'post' THEN SELECT user_id, concat_ws(E'\n', caption, array_to_string(poll_options, ' / '), coalesce(video_url, image_url)) INTO _owner, _copy FROM public.posts WHERE id = _id AND public.can_view_post(_id);
    WHEN 'reel' THEN SELECT user_id, concat_ws(E'\n', caption, video_url) INTO _owner, _copy FROM public.reels WHERE id = _id AND public.can_view_reel(_id);
    WHEN 'story' THEN SELECT user_id, concat_ws(E'\n', caption, coalesce(video_url, image_url)) INTO _owner, _copy FROM public.stories WHERE id = _id AND public.can_view_story(_id);
    WHEN 'comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.comments WHERE id = _id AND public.can_view_post(post_id);
    WHEN 'reel_comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.reel_comments WHERE id = _id AND public.can_view_reel(reel_id);
    WHEN 'message' THEN SELECT sender_id, content INTO _owner, _copy FROM public.messages WHERE id = _id AND receiver_id = _uid;
    WHEN 'group_message' THEN SELECT m.sender_id, m.content INTO _owner, _copy FROM public.group_messages m
      WHERE m.id = _id AND EXISTS (SELECT 1 FROM public.chat_group_members g WHERE g.group_id = m.group_id AND g.user_id = _uid);
    WHEN 'listing' THEN SELECT seller_id, concat_ws(E'\n', title, description, image_url) INTO _owner, _copy FROM public.marketplace_listings WHERE id = _id;
    WHEN 'job' THEN SELECT poster_id, concat_ws(E'\n', title, company, description, apply_url) INTO _owner, _copy FROM public.job_listings WHERE id = _id;
    WHEN 'fundraiser' THEN SELECT organizer_id, concat_ws(E'\n', title, story, payment_info) INTO _owner, _copy FROM public.fundraisers WHERE id = _id;
    WHEN 'event' THEN SELECT host_id, concat_ws(E'\n', title, description, location) INTO _owner, _copy FROM public.events WHERE id = _id AND public.can_view_event(_id);
    WHEN 'page' THEN SELECT owner_id, concat_ws(E'\n', name, about, website) INTO _owner, _copy FROM public.pages WHERE id = _id;
    WHEN 'group' THEN SELECT created_by, concat_ws(E'\n', name, description) INTO _owner, _copy FROM public.community_groups WHERE id = _id;
    WHEN 'crew' THEN SELECT l.user_id, c.name INTO _owner, _copy FROM public.crews c JOIN public.crew_members l ON l.crew_id = c.id AND l.leader
      WHERE c.id = _id AND (EXISTS (SELECT 1 FROM public.crew_members m WHERE m.crew_id = _id AND m.user_id = _uid) OR EXISTS (SELECT 1 FROM public.crew_invites i WHERE i.crew_id = _id AND i.user_id = _uid));
    WHEN 'group_post' THEN SELECT p.user_id, p.body INTO _owner, _copy FROM public.community_group_posts p
      WHERE p.id = _id AND EXISTS (SELECT 1 FROM public.community_group_members g WHERE g.group_id = p.group_id AND g.user_id = _uid AND g.status = 'active');
    WHEN 'live_stream' THEN SELECT s.host_id, s.title INTO _owner, _copy FROM public.live_streams s
      WHERE s.id = _id AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = s.host_id);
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
CREATE OR REPLACE FUNCTION public.report_table(_type text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages'
    WHEN 'crew' THEN 'crews' WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
    WHEN 'live_stream' THEN 'live_streams' WHEN 'live_message' THEN 'live_stream_messages'
  END;
$function$;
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
    'tokens', (SELECT coalesce(sum(tokens), 0) FROM public.aura_results) + (SELECT coalesce(sum(amount), 0) FROM public.token_gifts),
    'spent', (SELECT coalesce(sum(price), 0) FROM public.shop_owned),
    'crews', (SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.members DESC, k.name), '[]') FROM (
      SELECT c.id, c.name, (SELECT count(*) FROM public.crew_members m WHERE m.crew_id = c.id) AS members FROM public.crews c ORDER BY 3 DESC, c.name LIMIT 100) k),
    'top', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.aura DESC), '[]') FROM (
      SELECT p.id, p.username, p.full_name, p.avatar_url, s.aura, s.people, public.aura_stage(s.aura) AS stage
      FROM public.aura_scores(_month) s JOIN public.profiles p ON p.id = s.user_id
      WHERE NOT EXISTS (SELECT 1 FROM public.aura_members m WHERE m.user_id = p.id AND m.barred) ORDER BY s.aura DESC LIMIT 30) t),
    'barred', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'full_name', p.full_name, 'avatar_url', p.avatar_url)), '[]')
      FROM public.aura_members m JOIN public.profiles p ON p.id = m.user_id WHERE m.barred));
END $$;
CREATE OR REPLACE FUNCTION public.team_end_crew(_crew UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _name TEXT;
  _leader UUID;
BEGIN
  PERFORM public.assert_team(2);
  PERFORM public.aura_turn();
  SELECT c.name, m.user_id INTO _name, _leader FROM public.crews c JOIN public.crew_members m ON m.crew_id = c.id AND m.leader WHERE c.id = _crew;
  IF NOT FOUND THEN RAISE EXCEPTION 'This crew no longer exists'; END IF;
  INSERT INTO public.notifications (user_id, type, title, body)
    SELECT user_id, 'aura', 'Your crew was ended', 'The PIXEL team ended ' || _name || '. You can start or join another one.' FROM public.crew_members WHERE crew_id = _crew;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, content_type, content_id, snapshot, note) VALUES (auth.uid(), _leader, 'end_crew', 'crew', _crew, _name, _name);
  DELETE FROM public.crews WHERE id = _crew;
END $$;

CREATE OR REPLACE FUNCTION public.team_give_tokens(_user_id UUID, _amount INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  IF _amount IS NULL OR _amount NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Choose between 1 and 500 tokens'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id) THEN RAISE EXCEPTION 'This account no longer exists'; END IF;
  INSERT INTO public.token_gifts (user_id, amount) VALUES (_user_id, _amount);
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note) VALUES (auth.uid(), _user_id, 'give_tokens', _amount || ' tokens');
  INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'aura', _amount || ' Aura Tokens for you', 'A gift from the PIXEL team. Spend them in the shop.');
END $$;

-- Data export and account deletion include all of it.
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
    ('crew_members', ARRAY['user_id'], true), ('crew_invites', ARRAY['user_id', 'invited_by'], true),
    ('shop_owned', ARRAY['user_id'], true), ('shop_wearing', ARRAY['user_id'], true), ('token_gifts', ARRAY['user_id'], true),
    ('profiles', ARRAY['id'], true);
$function$;
REVOKE ALL ON FUNCTION public.crew_member_gone(), public.aura_tokens(UUID), public.aura_events(DATE, UUID[]), public.crew_bonus(INTEGER), public.crew_candidates(UUID), public.crew_standings(DATE, UUID), public.assert_crew_ready(BOOLEAN),
  public.my_shop(), public.wear_item(TEXT, BOOLEAN), public.buy_item(TEXT), public.pixel_badges(UUID[]), public.create_crew(TEXT), public.invite_to_crew(UUID),
  public.answer_crew_invite(UUID, BOOLEAN), public.leave_crew(UUID), public.my_crew(), public.my_recap(DATE), public.team_end_crew(UUID), public.team_give_tokens(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_shop(), public.wear_item(TEXT, BOOLEAN), public.buy_item(TEXT), public.pixel_badges(UUID[]), public.create_crew(TEXT), public.invite_to_crew(UUID),
  public.answer_crew_invite(UUID, BOOLEAN), public.leave_crew(UUID), public.my_crew(), public.my_recap(DATE), public.team_end_crew(UUID), public.team_give_tokens(UUID, INTEGER) TO authenticated;
