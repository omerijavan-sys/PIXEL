-- PIXEL's own plans (Spark, Nova, Eclipse) and badges, apart from Primegram Premium,
-- and a Verified badge that admins give after a request and nobody can buy.

-- ── Plans ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.plans (
  plan TEXT PRIMARY KEY,
  level INTEGER NOT NULL UNIQUE,
  price_kes INTEGER NOT NULL CHECK (price_kes >= 10)
);
INSERT INTO public.plans (plan, level, price_kes) VALUES ('spark', 1, 150), ('nova', 2, 400), ('eclipse', 3, 1000) ON CONFLICT DO NOTHING;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.plans TO authenticated;
DROP POLICY IF EXISTS "Members see plans" ON public.plans;
CREATE POLICY "Members see plans" ON public.plans FOR SELECT TO authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.memberships (
  user_id UUID PRIMARY KEY,
  plan TEXT NOT NULL REFERENCES public.plans(plan),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.membership_payments (
  reference TEXT PRIMARY KEY DEFAULT 'px_' || replace(gen_random_uuid()::text, '-', ''),
  user_id UUID NOT NULL,
  plan TEXT NOT NULL REFERENCES public.plans(plan),
  amount_kes INTEGER NOT NULL,
  channel TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS membership_payments_user_idx ON public.membership_payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS membership_payments_paid_idx ON public.membership_payments (paid_at DESC) WHERE paid_at IS NOT NULL;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_payments ENABLE ROW LEVEL SECURITY;
-- Members read their own rows. Only the functions below write.
REVOKE ALL ON public.memberships, public.membership_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.memberships, public.membership_payments TO authenticated;
DROP POLICY IF EXISTS "Members see their own plan" ON public.memberships;
CREATE POLICY "Members see their own plan" ON public.memberships FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.second_factor_ok()));
DROP POLICY IF EXISTS "Members see their own payments" ON public.membership_payments;
CREATE POLICY "Members see their own payments" ON public.membership_payments FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.second_factor_ok()));

-- 0 none, 1 Spark, 2 Nova, 3 Eclipse. Used by scheduling, insights and profile style.
CREATE OR REPLACE FUNCTION public.effective_level(p_uid UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT p.level FROM public.memberships m JOIN public.plans p ON p.plan = m.plan WHERE m.user_id = p_uid AND m.expires_at > now()), 0);
$$;
CREATE OR REPLACE FUNCTION public.my_level()
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.effective_level(auth.uid()) $$;

-- Adds time to someone's plan. Changing plan never loses what was paid: the better plan is kept,
-- and time on the cheaper one becomes the days it is worth on the better one.
CREATE OR REPLACE FUNCTION public.extend_membership(_user_id UUID, _plan TEXT, _days INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _new public.plans;
  _old public.plans;
  _left INTERVAL := INTERVAL '0';
  _add INTERVAL := make_interval(days => _days);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('membership:' || _user_id, 0));
  SELECT * INTO STRICT _new FROM public.plans WHERE plan = _plan;
  SELECT p.* INTO _old FROM public.memberships m JOIN public.plans p ON p.plan = m.plan WHERE m.user_id = _user_id AND m.expires_at > now();
  IF _old.plan IS NOT NULL THEN
    SELECT expires_at - now() INTO _left FROM public.memberships WHERE user_id = _user_id;
    IF _new.level >= _old.level THEN
      _left := _left * (_old.price_kes::double precision / _new.price_kes);
    ELSE
      _add := _add * (_new.price_kes::double precision / _old.price_kes);
      _new := _old;
    END IF;
  END IF;
  INSERT INTO public.memberships (user_id, plan, expires_at) VALUES (_user_id, _new.plan, now() + _left + _add)
    ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, expires_at = EXCLUDED.expires_at, updated_at = now();
END $$;

-- ── Payments ────────────────────────────────────────────────────────────
-- Called as the member by the pixel-membership function, which then opens Paystack's checkout with this reference.
CREATE OR REPLACE FUNCTION public.start_membership_payment(_plan TEXT)
RETURNS TABLE (reference TEXT, amount_kes INTEGER) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _wanted public.plans;
BEGIN
  IF _uid IS NULL OR NOT public.can_participate() THEN RAISE EXCEPTION 'Sign in to subscribe' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _uid) THEN RAISE EXCEPTION 'Set up your PIXEL profile first'; END IF;
  SELECT * INTO _wanted FROM public.plans p WHERE p.plan = _plan;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown plan'; END IF;
  IF _wanted.level < public.effective_level(_uid) THEN RAISE EXCEPTION 'You can choose this plan when your current one ends'; END IF;
  IF (SELECT count(*) FROM public.membership_payments m WHERE m.user_id = _uid AND m.paid_at IS NULL AND m.created_at > now() - INTERVAL '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Too many tries. Wait an hour and try again.';
  END IF;
  RETURN QUERY INSERT INTO public.membership_payments AS m (user_id, plan, amount_kes) VALUES (_uid, _wanted.plan, _wanted.price_kes)
    RETURNING m.reference, m.amount_kes;
END $$;

-- Called only by the pixel-membership function, after Paystack itself confirmed the payment. Counts each payment once.
CREATE OR REPLACE FUNCTION public.complete_membership_payment(_reference TEXT, _amount_kes NUMERIC, _channel TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _payment public.membership_payments;
BEGIN
  SELECT * INTO _payment FROM public.membership_payments WHERE reference = _reference FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF _payment.paid_at IS NOT NULL THEN RETURN 'done'; END IF;
  IF _amount_kes IS DISTINCT FROM _payment.amount_kes THEN RETURN 'wrong_amount'; END IF;
  UPDATE public.membership_payments SET paid_at = now(), channel = _channel WHERE reference = _reference;
  PERFORM public.extend_membership(_payment.user_id, _payment.plan, 30);
  INSERT INTO public.notifications (user_id, type, title, body)
    SELECT _payment.user_id, 'membership', initcap(m.plan) || ' is yours', 'Your plan lasts until ' || to_char(m.expires_at AT TIME ZONE 'Africa/Nairobi', 'FMDD FMMonth YYYY') || '. Thank you for supporting PIXEL.'
    FROM public.memberships m WHERE m.user_id = _payment.user_id;
  RETURN 'done';
END $$;

-- ── Profile style and badges ────────────────────────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS profile_effect TEXT;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_profile_effect_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_profile_effect_check CHECK (profile_effect IN ('pulse', 'orbit', 'corona'));
GRANT SELECT (profile_effect), UPDATE (profile_effect) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.effect_level(_effect TEXT)
RETURNS INTEGER LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _effect WHEN 'pulse' THEN 1 WHEN 'orbit' THEN 2 WHEN 'corona' THEN 3 END;
$$;

CREATE OR REPLACE FUNCTION public.guard_accent()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.accent_color IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.accent_color IS DISTINCT FROM OLD.accent_color)
    AND (NEW.accent_color !~ '^#[0-9A-Fa-f]{6}$' OR public.effective_level(NEW.id) < 1) THEN
    RAISE EXCEPTION 'An accent colour needs a PIXEL plan';
  END IF;
  IF NEW.profile_effect IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.profile_effect IS DISTINCT FROM OLD.profile_effect)
    AND public.effective_level(NEW.id) < public.effect_level(NEW.profile_effect) THEN
    RAISE EXCEPTION 'This effect needs a bigger PIXEL plan';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pixel_guard_accent ON public.profiles;
CREATE TRIGGER pixel_guard_accent BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_accent();

-- Everything a plan shows on someone's name and photo. It all disappears by itself when the plan ends.
CREATE OR REPLACE FUNCTION public.pixel_badges(_ids UUID[])
RETURNS TABLE (id UUID, plan TEXT, verified BOOLEAN, accent TEXT, effect TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, l.plan, p.pixel_verified, CASE WHEN l.level >= 1 THEN p.accent_color END,
      CASE WHEN l.level >= public.effect_level(p.profile_effect) THEN p.profile_effect END
    FROM public.profiles p
    LEFT JOIN LATERAL (SELECT s.plan, s.level FROM public.memberships m JOIN public.plans s ON s.plan = m.plan WHERE m.user_id = p.id AND m.expires_at > now()) l ON true
    WHERE p.id = ANY (_ids[1:200]) AND (l.plan IS NOT NULL OR p.pixel_verified);
$$;

-- ── Verified ────────────────────────────────────────────────────────────
-- Also covers a profile created with the badge already on it.
CREATE OR REPLACE FUNCTION public.guard_pixel_verified_profile()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.pixel_verified IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.pixel_verified ELSE false END) AND public.team_level(auth.uid()) < 2 THEN
    RAISE EXCEPTION 'Only PIXEL administrators can change verification status';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protect_pixel_verified_profile ON public.profiles;
CREATE TRIGGER protect_pixel_verified_profile BEFORE INSERT OR UPDATE OF pixel_verified ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_pixel_verified_profile();

-- Admins give or take the badge, with or without a request.
CREATE OR REPLACE FUNCTION public.set_verified(_user_id UUID, _verified BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  IF _verified AND (public.is_suspended(_user_id) OR public.is_underage(_user_id)) THEN RAISE EXCEPTION 'This person can''t be verified now'; END IF;
  UPDATE public.profiles SET pixel_verified = _verified WHERE id = _user_id AND pixel_verified <> _verified;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action) VALUES (auth.uid(), _user_id, CASE WHEN _verified THEN 'verify' ELSE 'unverify' END);
  INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'membership',
    CASE WHEN _verified THEN 'You''re verified on PIXEL' ELSE 'Your Verified badge was removed' END,
    CASE WHEN _verified THEN 'The Verified badge now shows next to your name.' ELSE 'You can ask for it again under Plans and badges.' END);
END $$;

CREATE OR REPLACE FUNCTION public.review_pixel_verification(p_request_id UUID, p_status TEXT, p_review_note TEXT DEFAULT '')
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID;
  _note TEXT := btrim(coalesce(p_review_note, ''));
BEGIN
  PERFORM public.assert_team(2);
  IF p_status NOT IN ('approved', 'denied') THEN RAISE EXCEPTION 'Invalid review status'; END IF;
  IF char_length(_note) > 500 THEN RAISE EXCEPTION 'Review note is too long'; END IF;
  UPDATE public.pixel_verification_requests SET status = p_status, review_note = _note, reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = p_request_id AND status = 'pending' RETURNING user_id INTO _uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'This request was already reviewed'; END IF;
  IF p_status = 'approved' THEN
    PERFORM public.set_verified(_uid, true);
  ELSE
    INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note) VALUES (auth.uid(), _uid, 'decline_verification', nullif(_note, ''));
    INSERT INTO public.notifications (user_id, type, title, body) VALUES (_uid, 'membership', 'Your Verified request wasn''t approved',
      CASE WHEN _note = '' THEN 'You can ask again when something has changed.' ELSE _note END);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.team_verification_requests()
RETURNS TABLE (id UUID, created_at TIMESTAMPTZ, category TEXT, reason TEXT, user_id UUID, username TEXT, full_name TEXT, avatar_url TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  RETURN QUERY SELECT r.id, r.created_at, r.category, r.reason, p.id, p.username, p.full_name, p.avatar_url
    FROM public.pixel_verification_requests r JOIN public.profiles p ON p.id = r.user_id
    WHERE r.status = 'pending' ORDER BY r.created_at LIMIT 100;
END $$;
-- Moderators don't review these, so they don't read them either.
DROP POLICY IF EXISTS "Users and administrators can view verification requests" ON public.pixel_verification_requests;
DROP POLICY IF EXISTS "Users can view their verification requests" ON public.pixel_verification_requests;
CREATE POLICY "Users can view their verification requests" ON public.pixel_verification_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ── Admin ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.team_give_plan(_user_id UUID, _plan TEXT, _days INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  IF _days IS NULL OR _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose between 1 and 365 days'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE plan = _plan) THEN RAISE EXCEPTION 'Unknown plan'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id) THEN RAISE EXCEPTION 'This account no longer exists'; END IF;
  PERFORM public.extend_membership(_user_id, _plan, _days);
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note) VALUES (auth.uid(), _user_id, 'give_plan', initcap(_plan) || ', ' || _days || ' days');
  INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'membership', 'A gift from the PIXEL team', _days || ' days of ' || initcap(_plan) || ' were added to your account.');
END $$;

CREATE OR REPLACE FUNCTION public.team_end_plan(_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _plan TEXT;
BEGIN
  PERFORM public.assert_team(2);
  UPDATE public.memberships SET expires_at = now(), updated_at = now() WHERE user_id = _user_id AND expires_at > now() RETURNING plan INTO _plan;
  IF _plan IS NULL THEN RAISE EXCEPTION 'This person has no plan'; END IF;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note) VALUES (auth.uid(), _user_id, 'end_plan', initcap(_plan));
  INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'membership', 'Your ' || initcap(_plan) || ' plan was ended', 'The PIXEL team ended your plan. Contact support if you think this is a mistake.');
END $$;

CREATE OR REPLACE FUNCTION public.team_plans()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  RETURN jsonb_build_object(
    'income_30', (SELECT coalesce(sum(amount_kes), 0) FROM public.membership_payments WHERE paid_at > now() - INTERVAL '30 days'),
    'income_before', (SELECT coalesce(sum(amount_kes), 0) FROM public.membership_payments WHERE paid_at > now() - INTERVAL '60 days' AND paid_at <= now() - INTERVAL '30 days'),
    'plans', (SELECT jsonb_agg(jsonb_build_object('plan', p.plan, 'price_kes', p.price_kes,
      'members', (SELECT count(*) FROM public.memberships m WHERE m.plan = p.plan AND m.expires_at > now())) ORDER BY p.level) FROM public.plans p),
    'payments', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.paid_at DESC), '[]') FROM (
      SELECT m.reference, m.plan, m.amount_kes, m.channel, m.paid_at, m.user_id, p.username
      FROM public.membership_payments m LEFT JOIN public.profiles p ON p.id = m.user_id WHERE m.paid_at IS NOT NULL ORDER BY m.paid_at DESC LIMIT 50) x));
END $$;

DROP FUNCTION IF EXISTS public.team_find_members(TEXT, TEXT, INTEGER);
CREATE FUNCTION public.team_find_members(_query TEXT DEFAULT '', _filter TEXT DEFAULT 'all', _offset INTEGER DEFAULT 0)
RETURNS TABLE (id UUID, username TEXT, full_name TEXT, avatar_url TEXT, created_at TIMESTAMPTZ, role TEXT, is_deactivated BOOLEAN,
  is_suspended BOOLEAN, suspended_until TIMESTAMPTZ, suspension_reason TEXT, posts BIGINT, reports BIGINT, verified BOOLEAN, plan TEXT, plan_until TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _like TEXT := '%' || replace(replace(replace(btrim(coalesce(_query, ''), ' @'), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  PERFORM public.assert_team(1);
  RETURN QUERY SELECT p.id, p.username, p.full_name, p.avatar_url, p.created_at, a.role, p.is_deactivated,
      s.user_id IS NOT NULL, s.suspended_until, s.reason,
      (SELECT count(*) FROM public.posts o WHERE o.user_id = p.id),
      (SELECT count(*) FROM public.content_reports r WHERE r.target_user_id = p.id AND r.status <> 'dismissed'),
      p.pixel_verified, m.plan, m.expires_at
    FROM public.profiles p
    LEFT JOIN public.admin_users a ON a.user_id = p.id
    LEFT JOIN public.account_suspensions s ON s.user_id = p.id AND (s.suspended_until IS NULL OR s.suspended_until > now())
    LEFT JOIN public.memberships m ON m.user_id = p.id AND m.expires_at > now()
    WHERE (p.username ILIKE _like OR p.full_name ILIKE _like)
      AND CASE _filter WHEN 'suspended' THEN s.user_id IS NOT NULL
        WHEN 'reported' THEN EXISTS (SELECT 1 FROM public.content_reports r WHERE r.target_user_id = p.id AND r.status <> 'dismissed')
        WHEN 'plan' THEN m.user_id IS NOT NULL
        WHEN 'verified' THEN p.pixel_verified
        ELSE true END
    ORDER BY p.created_at DESC, p.id LIMIT 30 OFFSET greatest(_offset, 0);
END $$;

REVOKE ALL ON FUNCTION public.extend_membership(UUID, TEXT, INTEGER), public.complete_membership_payment(TEXT, NUMERIC, TEXT),
  public.effect_level(TEXT), public.guard_accent() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_membership_payment(TEXT, NUMERIC, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.effective_level(UUID), public.my_level(), public.start_membership_payment(TEXT), public.pixel_badges(UUID[]), public.set_verified(UUID, BOOLEAN),
  public.review_pixel_verification(UUID, TEXT, TEXT), public.team_verification_requests(), public.team_give_plan(UUID, TEXT, INTEGER),
  public.team_end_plan(UUID), public.team_plans(), public.team_find_members(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_level(), public.start_membership_payment(TEXT), public.pixel_badges(UUID[]), public.set_verified(UUID, BOOLEAN),
  public.review_pixel_verification(UUID, TEXT, TEXT), public.team_verification_requests(), public.team_give_plan(UUID, TEXT, INTEGER),
  public.team_end_plan(UUID), public.team_plans(), public.team_find_members(TEXT, TEXT, INTEGER) TO authenticated;

-- Data export and account deletion include plans and payments.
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
    ('memberships', ARRAY['user_id'], true), ('membership_payments', ARRAY['user_id'], true), ('profiles', ARRAY['id'], true);
$function$;

-- Same rule as before, with the new plan name.
CREATE OR REPLACE FUNCTION public.guard_post_schedule()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;
    IF OLD.created_at <= now() THEN
      NEW.created_at := OLD.created_at;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.created_at IS NULL OR NEW.created_at <= now() + interval '2 minutes' THEN
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  IF NEW.created_at > now() + interval '30 days 5 minutes' THEN
    RAISE EXCEPTION 'Posts can be scheduled up to 30 days ahead' USING ERRCODE = 'check_violation';
  END IF;
  IF public.post_schedule_level(NEW.user_id) < 2 THEN
    RAISE EXCEPTION 'Scheduling posts needs the Nova plan' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$function$;
