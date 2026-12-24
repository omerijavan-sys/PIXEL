-- PIXEL's own team (owner, admin, moderator), kept apart from Primegram X's roles,
-- with an overview, member search, announcements and a log of what the team does.

-- ── Team ────────────────────────────────────────────────────────────────
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS role TEXT;
UPDATE public.admin_users SET role = 'owner' WHERE role IS NULL; -- until now everyone here could do everything
ALTER TABLE public.admin_users ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE public.admin_users ADD CONSTRAINT admin_users_role_check CHECK (role IN ('owner', 'admin', 'moderator'));
-- Changed only through set_team_role().
REVOKE ALL ON public.admin_users FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.admin_users FROM authenticated;

-- 3 owner, 2 admin, 1 moderator, 0 everyone else.
CREATE OR REPLACE FUNCTION public.team_level(_user_id UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT CASE role WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 1 END FROM public.admin_users WHERE user_id = _user_id), 0);
$$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.team_level(_user_id) > 0 $$;

CREATE OR REPLACE FUNCTION public.assert_team(_level INTEGER)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR public.team_level(auth.uid()) < _level OR NOT public.second_factor_ok() THEN
    RAISE EXCEPTION 'Your role doesn''t allow this' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assert_moderator()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(1);
END $$;

-- Being verified is for admins to decide, not moderators.
CREATE OR REPLACE FUNCTION public.guard_pixel_verified_profile()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.pixel_verified IS DISTINCT FROM OLD.pixel_verified AND public.team_level(auth.uid()) < 2 THEN
    RAISE EXCEPTION 'Only PIXEL administrators can change verification status';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.my_team_role()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT role FROM public.admin_users WHERE user_id = auth.uid() AND public.second_factor_ok();
$$;

CREATE OR REPLACE FUNCTION public.team_members()
RETURNS TABLE (id UUID, username TEXT, full_name TEXT, avatar_url TEXT, role TEXT, two_factor BOOLEAN, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  RETURN QUERY SELECT a.user_id, p.username, p.full_name, p.avatar_url, a.role,
      EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = a.user_id AND f.status = 'verified'), a.created_at
    FROM public.admin_users a LEFT JOIN public.profiles p ON p.id = a.user_id
    ORDER BY public.team_level(a.user_id) DESC, a.created_at;
END $$;

-- Gives a role, or takes it away when _role is null.
CREATE OR REPLACE FUNCTION public.set_team_role(_user_id UUID, _role TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _before TEXT;
BEGIN
  LOCK TABLE public.admin_users IN SHARE ROW EXCLUSIVE MODE; -- two owners removing each other at once must not leave none
  PERFORM public.assert_team(3);
  IF _role IS NOT NULL AND _role NOT IN ('owner', 'admin', 'moderator') THEN RAISE EXCEPTION 'Unknown role'; END IF;
  SELECT role INTO _before FROM public.admin_users WHERE user_id = _user_id;
  IF _role IS NOT DISTINCT FROM _before THEN RETURN; END IF;
  IF _before = 'owner' AND (SELECT count(*) FROM public.admin_users WHERE role = 'owner') = 1 THEN
    RAISE EXCEPTION 'PIXEL needs at least one owner. Make someone else an owner first.';
  END IF;
  IF _role IS NULL THEN
    DELETE FROM public.admin_users WHERE user_id = _user_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND NOT is_deactivated) OR public.is_suspended(_user_id) OR public.is_underage(_user_id) THEN
      RAISE EXCEPTION 'This person can''t join the team';
    END IF;
    INSERT INTO public.admin_users (user_id, role) VALUES (_user_id, _role) ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
  END IF;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note)
    VALUES (auth.uid(), _user_id, 'set_role', coalesce(_before, 'member') || ' → ' || coalesce(_role, 'member'));
  IF _user_id <> auth.uid() THEN
    INSERT INTO public.notifications (user_id, type, title, body) VALUES (_user_id, 'moderation',
      CASE WHEN _role IS NULL THEN 'You''re no longer on the PIXEL team' ELSE 'Your role on the PIXEL team: ' || _role END,
      CASE WHEN _role IS NULL THEN 'Thank you for your help.' ELSE 'Open Settings, then Admin. Please turn on two-factor authentication first.' END);
  END IF;
END $$;

-- ── Overview ────────────────────────────────────────────────────────────
-- Counts only: nobody's activity is listed. "Active" means did something, not just opened the app.
CREATE OR REPLACE FUNCTION public.active_members(_from TIMESTAMPTZ, _to TIMESTAMPTZ)
RETURNS BIGINT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(DISTINCT u) FROM (
    SELECT user_id AS u FROM public.posts WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT user_id FROM public.reels WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT user_id FROM public.stories WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT user_id FROM public.comments WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT user_id FROM public.likes WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT sender_id FROM public.messages WHERE created_at >= _from AND created_at < _to
    UNION ALL SELECT follower_id FROM public.follows WHERE created_at >= _from AND created_at < _to
  ) a;
$$;

CREATE OR REPLACE FUNCTION public.team_overview()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _week TIMESTAMPTZ := now() - INTERVAL '7 days';
  _before TIMESTAMPTZ := now() - INTERVAL '14 days';
BEGIN
  PERFORM public.assert_team(1);
  RETURN jsonb_build_object(
    'members', (SELECT count(*) FROM public.profiles),
    'open_reports', (SELECT count(*) FROM public.content_reports WHERE status IN ('pending', 'reviewing')),
    'urgent_reports', (SELECT count(*) FROM public.content_reports WHERE status IN ('pending', 'reviewing') AND reason IN ('child_safety', 'self_harm')),
    'open_appeals', (SELECT count(*) FROM public.moderation_appeals WHERE status = 'pending'),
    'suspended', (SELECT count(*) FROM public.account_suspensions WHERE suspended_until IS NULL OR suspended_until > now()),
    'week', jsonb_build_object(
      'new_members', (SELECT count(*) FROM public.profiles WHERE created_at >= _week),
      'active', public.active_members(_week, now()),
      'posts', (SELECT count(*) FROM public.posts WHERE created_at >= _week AND created_at <= now()),
      'reels', (SELECT count(*) FROM public.reels WHERE created_at >= _week),
      'messages', (SELECT count(*) FROM public.messages WHERE created_at >= _week)),
    'week_before', jsonb_build_object(
      'new_members', (SELECT count(*) FROM public.profiles WHERE created_at >= _before AND created_at < _week),
      'active', public.active_members(_before, _week),
      'posts', (SELECT count(*) FROM public.posts WHERE created_at >= _before AND created_at < _week),
      'reels', (SELECT count(*) FROM public.reels WHERE created_at >= _before AND created_at < _week),
      'messages', (SELECT count(*) FROM public.messages WHERE created_at >= _before AND created_at < _week)));
END $$;

-- ── Members ─────────────────────────────────────────────────────────────
-- Unlike the app's own lists this includes deactivated people, marked as such. No emails, phone numbers or birth dates.
CREATE OR REPLACE FUNCTION public.team_find_members(_query TEXT DEFAULT '', _filter TEXT DEFAULT 'all', _offset INTEGER DEFAULT 0)
RETURNS TABLE (id UUID, username TEXT, full_name TEXT, avatar_url TEXT, created_at TIMESTAMPTZ, role TEXT, is_deactivated BOOLEAN,
  is_suspended BOOLEAN, suspended_until TIMESTAMPTZ, suspension_reason TEXT, posts BIGINT, reports BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _like TEXT := '%' || replace(replace(replace(btrim(coalesce(_query, ''), ' @'), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  PERFORM public.assert_team(1);
  RETURN QUERY SELECT p.id, p.username, p.full_name, p.avatar_url, p.created_at, a.role, p.is_deactivated,
      s.user_id IS NOT NULL, s.suspended_until, s.reason,
      (SELECT count(*) FROM public.posts o WHERE o.user_id = p.id),
      (SELECT count(*) FROM public.content_reports r WHERE r.target_user_id = p.id AND r.status <> 'dismissed')
    FROM public.profiles p
    LEFT JOIN public.admin_users a ON a.user_id = p.id
    LEFT JOIN public.account_suspensions s ON s.user_id = p.id AND (s.suspended_until IS NULL OR s.suspended_until > now())
    WHERE (p.username ILIKE _like OR p.full_name ILIKE _like)
      AND CASE _filter WHEN 'suspended' THEN s.user_id IS NOT NULL
        WHEN 'reported' THEN EXISTS (SELECT 1 FROM public.content_reports r WHERE r.target_user_id = p.id AND r.status <> 'dismissed')
        ELSE true END
    ORDER BY p.created_at DESC, p.id LIMIT 30 OFFSET greatest(_offset, 0);
END $$;

CREATE OR REPLACE FUNCTION public.suspend_member(_user_id UUID, _reason TEXT, _days INTEGER DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(1);
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id) THEN RAISE EXCEPTION 'This account no longer exists'; END IF;
  IF public.is_admin(_user_id) THEN RAISE EXCEPTION 'Remove this person from the team first'; END IF;
  IF coalesce(_reason, '') NOT IN ('spam', 'harassment', 'hate', 'nudity', 'child_safety', 'self_harm', 'violence', 'scam', 'impersonation', 'intellectual_property', 'other') THEN
    RAISE EXCEPTION 'Choose a reason';
  END IF;
  IF _days IS NOT NULL AND _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose between 1 and 365 days'; END IF;
  INSERT INTO public.account_suspensions (user_id, reason, suspended_until, created_by)
    VALUES (_user_id, _reason, now() + make_interval(days => _days), auth.uid())
    ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, suspended_until = EXCLUDED.suspended_until, created_by = EXCLUDED.created_by, created_at = now();
  UPDATE public.live_streams SET status = 'ended', ended_at = now() WHERE host_id = _user_id AND status IN ('starting', 'live');
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, note)
    VALUES (auth.uid(), _user_id, 'suspend', _reason || ', ' || coalesce(_days || ' days', 'until lifted'));
END $$;

-- ── Announcements ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ
);
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.announcements TO authenticated;
DROP POLICY IF EXISTS "Members see current announcements" ON public.announcements;
CREATE POLICY "Members see current announcements" ON public.announcements FOR SELECT TO authenticated
  USING (ends_at IS NULL OR ends_at > now() OR (SELECT public.team_level(auth.uid())) >= 2);

CREATE OR REPLACE FUNCTION public.announce(_title TEXT, _body TEXT, _days INTEGER DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  IF _days IS NOT NULL AND _days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'Choose between 1 and 90 days'; END IF;
  IF char_length(btrim(coalesce(_title, ''))) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Add a title of up to 80 characters'; END IF;
  IF char_length(btrim(coalesce(_body, ''))) > 500 THEN RAISE EXCEPTION 'Keep the message under 500 characters'; END IF;
  INSERT INTO public.announcements (title, body, ends_at) VALUES (btrim(_title), btrim(coalesce(_body, '')), now() + make_interval(days => _days));
  INSERT INTO public.moderation_actions (admin_id, action, note) VALUES (auth.uid(), 'announce', btrim(_title));
END $$;

CREATE OR REPLACE FUNCTION public.end_announcement(_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _title TEXT;
BEGIN
  PERFORM public.assert_team(2);
  UPDATE public.announcements SET ends_at = now() WHERE id = _id AND (ends_at IS NULL OR ends_at > now()) RETURNING title INTO _title;
  IF _title IS NULL THEN RAISE EXCEPTION 'This announcement has already ended'; END IF;
  INSERT INTO public.moderation_actions (admin_id, action, note) VALUES (auth.uid(), 'end_announcement', _title);
END $$;

-- ── Log ─────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS moderation_actions_created_idx ON public.moderation_actions (created_at DESC);
CREATE OR REPLACE FUNCTION public.team_log(_offset INTEGER DEFAULT 0)
RETURNS TABLE (id UUID, created_at TIMESTAMPTZ, admin_id UUID, admin_username TEXT, target_user_id UUID, target_username TEXT, action TEXT, content_type TEXT, note TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_team(2);
  RETURN QUERY SELECT m.id, m.created_at, m.admin_id, a.username, m.target_user_id, t.username, m.action, m.content_type, m.note
    FROM public.moderation_actions m
    LEFT JOIN public.profiles a ON a.id = m.admin_id
    LEFT JOIN public.profiles t ON t.id = m.target_user_id
    ORDER BY m.created_at DESC, m.id LIMIT 50 OFFSET greatest(_offset, 0);
END $$;

REVOKE ALL ON FUNCTION public.team_level(UUID), public.assert_team(INTEGER), public.assert_moderator(), public.active_members(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_level(UUID) TO authenticated; -- used by the announcements policy
REVOKE ALL ON FUNCTION public.my_team_role(), public.team_members(), public.set_team_role(UUID, TEXT), public.team_overview(),
  public.team_find_members(TEXT, TEXT, INTEGER), public.suspend_member(UUID, TEXT, INTEGER), public.announce(TEXT, TEXT, INTEGER),
  public.end_announcement(UUID), public.team_log(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_team_role(), public.team_members(), public.set_team_role(UUID, TEXT), public.team_overview(),
  public.team_find_members(TEXT, TEXT, INTEGER), public.suspend_member(UUID, TEXT, INTEGER), public.announce(TEXT, TEXT, INTEGER),
  public.end_announcement(UUID), public.team_log(INTEGER) TO authenticated;
