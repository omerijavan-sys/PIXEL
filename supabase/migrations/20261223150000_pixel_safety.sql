-- Safety and legal: age check and terms, reporting of anything, moderation with
-- suspensions and appeals, data export and account deletion.
--
-- PIXEL shares its logins with Primegram X, so nothing here touches auth.users.

-- ── Private account facts ───────────────────────────────────────────────
-- Kept apart from profiles, which everyone can read.
CREATE TABLE IF NOT EXISTS public.account_private (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  birth_date DATE NOT NULL,
  terms_version TEXT,
  terms_accepted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.account_suspensions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  suspended_until TIMESTAMPTZ, -- NULL means until an admin lifts it
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Stops a deleted account quietly coming back the next time that login is used.
CREATE TABLE IF NOT EXISTS public.deleted_accounts (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.moderation_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS moderation_appeals_one_open ON public.moderation_appeals(user_id) WHERE status = 'pending';

-- What admins did, and to what.
CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  content_type TEXT,
  content_id UUID,
  snapshot TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- No policies: these are only reached through the functions below.
ALTER TABLE public.account_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_private, public.account_suspensions, public.deleted_accounts,
  public.moderation_appeals, public.moderation_actions FROM anon, authenticated;

-- ── Who may take part ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_suspended(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_suspensions s
    WHERE s.user_id = _user_id AND (s.suspended_until IS NULL OR s.suspended_until > now())
  );
$$;
CREATE OR REPLACE FUNCTION public.is_underage(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_private a
    WHERE a.user_id = _user_id AND a.birth_date > (current_date - INTERVAL '13 years')
  );
$$;
REVOKE ALL ON FUNCTION public.is_suspended(UUID), public.is_underage(UUID) FROM PUBLIC, anon, authenticated;

-- People who haven't given a birth date yet are let through, so app versions
-- without the age screen keep working.
CREATE OR REPLACE FUNCTION public.can_participate()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT public.is_suspended(auth.uid()) AND NOT public.is_underage(auth.uid())
    AND NOT EXISTS (SELECT 1 FROM public.deleted_accounts d WHERE d.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.can_participate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_participate() TO authenticated;

DO $$
DECLARE
  _table TEXT;
BEGIN
  FOREACH _table IN ARRAY ARRAY[
    'call_sessions', 'chat_group_members', 'chat_groups', 'comments', 'community_group_members',
    'community_group_posts', 'community_groups', 'event_rsvps', 'events', 'follow_requests', 'follows',
    'friend_requests', 'fundraiser_pledges', 'fundraisers', 'group_messages', 'job_listings', 'likes',
    'live_stream_messages', 'live_stream_signals', 'live_streams', 'marketplace_listings', 'message_reactions',
    'messages', 'notifications', 'page_admins', 'page_followers', 'page_posts', 'pages', 'poll_votes', 'posts',
    'profile_details', 'profile_experiences', 'profiles', 'reel_comments', 'reel_likes', 'reels', 'stories',
    'story_reactions', 'story_replies'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Suspended accounts cannot post" ON public.%I', _table);
    EXECUTE format('CREATE POLICY "Suspended accounts cannot post" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated '
      'WITH CHECK ((SELECT public.can_participate()))', _table);
    EXECUTE format('DROP POLICY IF EXISTS "Suspended accounts cannot edit" ON public.%I', _table);
    EXECUTE format('CREATE POLICY "Suspended accounts cannot edit" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated '
      'USING ((SELECT public.can_participate()))', _table);
  END LOOP;
END $$;

-- Some functions write on the caller's behalf and so skip the policies above.
CREATE OR REPLACE FUNCTION public.require_participation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_participate() THEN
    RAISE EXCEPTION 'Your account can''t do this right now' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_participation() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS require_participation ON public.profiles;
CREATE TRIGGER require_participation BEFORE UPDATE OF username, full_name, bio, website, avatar_url, cover_url ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.require_participation();
DROP TRIGGER IF EXISTS require_participation ON public.friend_requests;
CREATE TRIGGER require_participation BEFORE INSERT OR UPDATE ON public.friend_requests
  FOR EACH ROW EXECUTE FUNCTION public.require_participation();
DROP TRIGGER IF EXISTS require_participation ON public.follow_requests;
CREATE TRIGGER require_participation BEFORE INSERT ON public.follow_requests
  FOR EACH ROW EXECUTE FUNCTION public.require_participation();
DROP TRIGGER IF EXISTS require_participation ON public.community_group_members;
CREATE TRIGGER require_participation BEFORE INSERT ON public.community_group_members
  FOR EACH ROW EXECUTE FUNCTION public.require_participation();

-- Comments, listings and the like from suspended or underage accounts are hidden too.
CREATE OR REPLACE FUNCTION public.shows_content_of(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _user_id IS NOT DISTINCT FROM auth.uid() OR NOT (public.is_suspended(_user_id) OR public.is_underage(_user_id));
$$;
DO $$
DECLARE
  _item RECORD;
BEGIN
  FOR _item IN SELECT * FROM (VALUES
    ('comments', 'user_id'), ('reel_comments', 'user_id'), ('marketplace_listings', 'seller_id'), ('job_listings', 'poster_id'),
    ('fundraisers', 'organizer_id'), ('events', 'host_id'), ('pages', 'owner_id'), ('community_group_posts', 'user_id'), ('live_streams', 'host_id')
  ) AS t(name, owner) LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Suspended accounts are hidden" ON public.%I', _item.name);
    EXECUTE format('CREATE POLICY "Suspended accounts are hidden" ON public.%I AS RESTRICTIVE FOR SELECT TO anon, authenticated '
      'USING (public.shows_content_of(%I))', _item.name, _item.owner);
  END LOOP;
END $$;

-- Two older rules let anyone read every uploaded photo and video, whatever its audience.
-- "Users can read permitted social media" already covers what people are allowed to see.
DROP POLICY IF EXISTS "Post images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "pixel: Post images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Reel videos are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "pixel: Reel videos are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "pixel: People can read their own uploads" ON storage.objects;
CREATE POLICY "pixel: People can read their own uploads" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id IN ('posts', 'reels') AND (storage.foldername(name))[1] = auth.uid()::text);

-- As before, plus: nobody else sees the posts, reels or stories of a suspended or underage account.
CREATE OR REPLACE FUNCTION public.can_view_profile(_profile_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN p.id = auth.uid() THEN true
      WHEN public.is_suspended(p.id) OR public.is_underage(p.id) THEN false
      WHEN auth.uid() IS NULL THEN NOT p.is_private AND NOT p.profile_locked
      WHEN public.users_block_each_other(auth.uid(), p.id) THEN false
      WHEN p.profile_locked THEN EXISTS (
        SELECT 1 FROM public.friendships f
        WHERE f.user_low_id = LEAST(auth.uid(), p.id) AND f.user_high_id = GREATEST(auth.uid(), p.id)
      )
      WHEN NOT p.is_private THEN true
      ELSE EXISTS (
        SELECT 1 FROM public.follows f WHERE f.follower_id = auth.uid() AND f.following_id = p.id
      )
    END
    FROM public.profiles p
    WHERE p.id = _profile_id
  ), false);
$$;

-- ── Age and terms ───────────────────────────────────────────────────────
-- Everything the app needs to decide whether to open: one call at start-up.
CREATE OR REPLACE FUNCTION public.my_account_status(_terms_version TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR NOT public.second_factor_ok() THEN NULL ELSE jsonb_build_object(
    'deleted', EXISTS (SELECT 1 FROM public.deleted_accounts d WHERE d.user_id = auth.uid()),
    'has_birth_date', EXISTS (SELECT 1 FROM public.account_private a WHERE a.user_id = auth.uid()),
    'terms_accepted', EXISTS (SELECT 1 FROM public.account_private a WHERE a.user_id = auth.uid() AND a.terms_version = _terms_version),
    'too_young', public.is_underage(auth.uid()),
    'suspension', (SELECT jsonb_build_object('reason', s.reason, 'until', s.suspended_until) FROM public.account_suspensions s
                   WHERE s.user_id = auth.uid() AND public.is_suspended(auth.uid())),
    'appeal', (SELECT a.status FROM public.moderation_appeals a WHERE a.user_id = auth.uid() ORDER BY a.created_at DESC LIMIT 1)
  ) END;
$$;

-- The first birth date given sticks, so a refused child can't just try another year.
CREATE OR REPLACE FUNCTION public.confirm_account(_birth_date DATE, _terms_version TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF coalesce(_terms_version, '') = '' THEN RAISE EXCEPTION 'You need to agree to the terms'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.account_private WHERE user_id = _uid) THEN
    IF _birth_date IS NULL OR _birth_date > current_date OR _birth_date < (current_date - INTERVAL '120 years') THEN
      RAISE EXCEPTION 'Enter your real date of birth';
    END IF;
    INSERT INTO public.account_private (user_id, birth_date) VALUES (_uid, _birth_date) ON CONFLICT DO NOTHING;
    -- Teenagers start private; they can change it in settings.
    IF _birth_date > (current_date - INTERVAL '18 years') THEN
      UPDATE public.profiles SET is_private = true WHERE id = _uid AND NOT professional_mode;
    END IF;
  END IF;
  IF NOT public.is_underage(_uid) THEN
    UPDATE public.account_private SET terms_version = _terms_version, terms_accepted_at = now() WHERE user_id = _uid;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.submit_appeal(_message TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.is_suspended(auth.uid()) AND NOT public.is_underage(auth.uid()) THEN RAISE EXCEPTION 'There is nothing to appeal'; END IF;
  IF (SELECT count(*) FROM public.moderation_appeals WHERE user_id = auth.uid() AND created_at > now() - INTERVAL '7 days') >= 3 THEN
    RAISE EXCEPTION 'You can appeal up to 3 times a week';
  END IF;
  INSERT INTO public.moderation_appeals (user_id, message) VALUES (auth.uid(), btrim(_message));
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Your appeal is already being reviewed';
END $$;

-- ── Reports ─────────────────────────────────────────────────────────────
ALTER TABLE public.content_reports
  ADD COLUMN IF NOT EXISTS content_type TEXT NOT NULL DEFAULT 'post',
  ADD COLUMN IF NOT EXISTS content_id UUID,
  ADD COLUMN IF NOT EXISTS snapshot TEXT;
CREATE INDEX IF NOT EXISTS content_reports_content_idx ON public.content_reports(content_type, content_id);

DO $$
DECLARE
  _name TEXT;
BEGIN
  FOR _name IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.content_reports'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''spam''%'
  LOOP
    EXECUTE format('ALTER TABLE public.content_reports DROP CONSTRAINT %I', _name);
  END LOOP;
END $$;
ALTER TABLE public.content_reports ADD CONSTRAINT content_reports_reason_check CHECK (reason IN (
  'spam', 'harassment', 'hate', 'nudity', 'violence', 'scam', 'child_safety', 'self_harm', 'impersonation', 'intellectual_property', 'other'));

-- Reportable things and the table each lives in. A profile has no table entry: it can be suspended, not removed.
CREATE OR REPLACE FUNCTION public.report_table(_type TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages'
    WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
  END;
$$;

-- App versions before this one insert post reports directly; fill in the new columns for them.
CREATE OR REPLACE FUNCTION public.complete_content_report()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.content_id IS NULL THEN
    NEW.content_type := CASE WHEN NEW.post_id IS NULL THEN 'profile' ELSE 'post' END;
    NEW.content_id := coalesce(NEW.post_id, NEW.target_user_id);
    SELECT left(concat_ws(E'\n', p.caption, coalesce(p.video_url, p.image_url)), 4000) INTO NEW.snapshot
      FROM public.posts p WHERE p.id = NEW.post_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.report_table(TEXT), public.complete_content_report() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS complete_content_report ON public.content_reports;
CREATE TRIGGER complete_content_report BEFORE INSERT ON public.content_reports
  FOR EACH ROW EXECUTE FUNCTION public.complete_content_report();
UPDATE public.content_reports SET content_type = CASE WHEN post_id IS NULL THEN 'profile' ELSE 'post' END,
  content_id = coalesce(post_id, target_user_id) WHERE content_id IS NULL;

-- Direct access stays only for what older app versions do.
REVOKE INSERT, UPDATE ON public.content_reports FROM anon, authenticated;
GRANT INSERT (reporter_id, target_user_id, post_id, reason, details), UPDATE (status) ON public.content_reports TO authenticated;

-- Reports something the caller can see. Keeps a copy of the text, so deleting it doesn't destroy the evidence.
CREATE OR REPLACE FUNCTION public.report_content(_type TEXT, _id UUID, _reason TEXT, _details TEXT DEFAULT '')
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
    WHEN 'group_post' THEN SELECT p.user_id, p.body INTO _owner, _copy FROM public.community_group_posts p
      WHERE p.id = _id AND EXISTS (SELECT 1 FROM public.community_group_members g WHERE g.group_id = p.group_id AND g.user_id = _uid AND g.status = 'active');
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
END $$;

-- ── Moderation ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.assert_moderator()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) OR NOT public.second_factor_ok() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.content_exists(_type TEXT, _id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _found BOOLEAN;
BEGIN
  IF public.report_table(_type) IS NULL THEN RETURN false; END IF;
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1)', public.report_table(_type)) INTO _found USING _id;
  RETURN _found;
END $$;
REVOKE ALL ON FUNCTION public.assert_moderator(), public.content_exists(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.moderation_reports(_open BOOLEAN DEFAULT true)
RETURNS TABLE (id UUID, content_type TEXT, content_id UUID, reason TEXT, details TEXT, snapshot TEXT, status TEXT, created_at TIMESTAMPTZ,
  target_user_id UUID, target_username TEXT, target_suspended BOOLEAN, reporter_username TEXT, times_reported BIGINT, can_remove BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN QUERY
    SELECT r.id, r.content_type, r.content_id, r.reason, r.details, r.snapshot, r.status, r.created_at,
      r.target_user_id, t.username, public.is_suspended(r.target_user_id), p.username,
      (SELECT count(DISTINCT o.reporter_id) FROM public.content_reports o WHERE o.content_type = r.content_type AND o.content_id = r.content_id),
      public.content_exists(r.content_type, r.content_id)
    FROM public.content_reports r
    LEFT JOIN public.profiles t ON t.id = r.target_user_id
    LEFT JOIN public.profiles p ON p.id = r.reporter_id
    WHERE (r.status IN ('pending', 'reviewing')) = _open
    -- Children and self-harm first, then oldest waiting; the history shows newest first.
    ORDER BY CASE WHEN _open AND r.reason IN ('child_safety', 'self_harm') THEN 0 ELSE 1 END,
      CASE WHEN _open THEN r.created_at END ASC, r.created_at DESC
    LIMIT 100;
END $$;

-- _action: 'dismiss', 'remove' (the content) or 'suspend' (the person). _days NULL suspends until lifted.
CREATE OR REPLACE FUNCTION public.moderate_report(_report_id UUID, _action TEXT, _days INTEGER DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _report public.content_reports;
BEGIN
  PERFORM public.assert_moderator();
  SELECT * INTO _report FROM public.content_reports WHERE id = _report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;
  IF _action = 'remove' THEN
    IF NOT public.content_exists(_report.content_type, _report.content_id) THEN RAISE EXCEPTION 'There is nothing left to remove'; END IF;
    EXECUTE format('DELETE FROM public.%I WHERE id = $1', public.report_table(_report.content_type)) USING _report.content_id;
    INSERT INTO public.notifications (user_id, type, title, body) VALUES (_report.target_user_id, 'moderation',
      'We removed your ' || replace(_report.content_type, '_', ' '), 'It broke the Community Rules. Repeated breaches can lead to suspension.');
  ELSIF _action = 'suspend' THEN
    IF public.is_admin(_report.target_user_id) THEN RAISE EXCEPTION 'Admins can''t be suspended'; END IF;
    IF _days IS NOT NULL AND _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose between 1 and 365 days'; END IF;
    INSERT INTO public.account_suspensions (user_id, reason, suspended_until, created_by)
    VALUES (_report.target_user_id, _report.reason, now() + make_interval(days => _days), auth.uid())
    ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, suspended_until = EXCLUDED.suspended_until,
      created_by = EXCLUDED.created_by, created_at = now();
  ELSIF _action IS DISTINCT FROM 'dismiss' THEN
    RAISE EXCEPTION 'Unknown action';
  END IF;
  UPDATE public.content_reports SET status = CASE WHEN _action = 'dismiss' THEN 'dismissed' ELSE 'resolved' END
    WHERE content_type = _report.content_type AND content_id = _report.content_id AND status IN ('pending', 'reviewing');
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, content_type, content_id, snapshot, note)
  VALUES (auth.uid(), _report.target_user_id, _action, _report.content_type, _report.content_id, _report.snapshot,
    CASE WHEN _action = 'suspend' THEN coalesce(_days || ' days', 'until lifted') END);
END $$;

CREATE OR REPLACE FUNCTION public.lift_suspension(_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  DELETE FROM public.account_suspensions WHERE user_id = _user_id;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action) VALUES (auth.uid(), _user_id, 'lift_suspension');
END $$;

CREATE OR REPLACE FUNCTION public.moderation_open_appeals()
RETURNS TABLE (id UUID, user_id UUID, username TEXT, message TEXT, created_at TIMESTAMPTZ, about TEXT, suspended_until TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN QUERY
    SELECT a.id, a.user_id, p.username, a.message, a.created_at,
      CASE WHEN public.is_suspended(a.user_id) THEN s.reason ELSE 'age' END, s.suspended_until
    FROM public.moderation_appeals a
    LEFT JOIN public.profiles p ON p.id = a.user_id
    LEFT JOIN public.account_suspensions s ON s.user_id = a.user_id
    WHERE a.status = 'pending' ORDER BY a.created_at LIMIT 100;
END $$;

-- Accepting lifts a suspension; for an age appeal it lets the person enter their birth date again.
CREATE OR REPLACE FUNCTION public.review_appeal(_appeal_id UUID, _accept BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _user UUID;
BEGIN
  PERFORM public.assert_moderator();
  UPDATE public.moderation_appeals SET status = CASE WHEN _accept THEN 'accepted' ELSE 'declined' END,
    reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = _appeal_id AND status = 'pending' RETURNING user_id INTO _user;
  IF _user IS NULL THEN RAISE EXCEPTION 'This appeal was already reviewed'; END IF;
  IF _accept THEN
    IF public.is_suspended(_user) THEN
      DELETE FROM public.account_suspensions WHERE user_id = _user;
    ELSE
      DELETE FROM public.account_private WHERE user_id = _user AND public.is_underage(_user);
    END IF;
  END IF;
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action)
  VALUES (auth.uid(), _user, CASE WHEN _accept THEN 'accept_appeal' ELSE 'decline_appeal' END);
END $$;

-- ── Your data ───────────────────────────────────────────────────────────
-- Every table holding someone's data and the columns that say whose it is.
-- Add new tables here, or export and deletion will miss them.
-- Not deleted: reports and moderation records, and other people's blocks of you.
CREATE OR REPLACE FUNCTION public.personal_tables()
RETURNS TABLE (name TEXT, owner_columns TEXT[], exported BOOLEAN) LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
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
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('profiles', ARRAY['id'], true);
$$;

CREATE OR REPLACE FUNCTION public.owner_condition(_columns TEXT[])
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT string_agg(format('t.%I = $1', c), ' OR ') FROM unnest(_columns) c;
$$;
REVOKE ALL ON FUNCTION public.personal_tables(), public.owner_condition(TEXT[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _table RECORD;
  _rows JSONB;
  _result JSONB;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT jsonb_build_object('exported_at', now(),
    'account', (SELECT to_jsonb(a) - 'user_id' FROM public.account_private a WHERE a.user_id = _uid),
    'reports_you_sent', (SELECT coalesce(jsonb_agg(jsonb_build_object('content_type', r.content_type, 'reason', r.reason,
      'details', r.details, 'status', r.status, 'created_at', r.created_at)), '[]') FROM public.content_reports r WHERE r.reporter_id = _uid))
    INTO _result;
  FOR _table IN SELECT * FROM public.personal_tables() WHERE exported LOOP
    EXECUTE format('SELECT jsonb_agg(to_jsonb(t)) FROM public.%I t WHERE %s', _table.name, public.owner_condition(_table.owner_columns))
      INTO _rows USING _uid;
    IF _rows IS NOT NULL THEN _result := _result || jsonb_build_object(_table.name, _rows); END IF;
  END LOOP;
  RETURN _result;
END $$;

-- Links to every file the caller uploaded: uploads always sit in a folder named after the user.
CREATE OR REPLACE FUNCTION public.my_media_urls()
RETURNS TEXT[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _table RECORD;
  _found TEXT[];
  _urls TEXT[] := '{}';
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  FOR _table IN SELECT * FROM public.personal_tables() LOOP
    EXECUTE format('SELECT array_agg(DISTINCT m[1]) FROM public.%I t, regexp_matches(to_jsonb(t)::text, $2, ''g'') m WHERE %s',
      _table.name, public.owner_condition(_table.owner_columns))
      INTO _found USING _uid, '(https?://[^"\s\\<>]+/' || _uid || '/[^"\s\\<>]+)';
    _urls := _urls || coalesce(_found, '{}');
  END LOOP;
  RETURN ARRAY(SELECT DISTINCT unnest(_urls));
END $$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _table RECORD;
  _heir RECORD;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  -- Groups with a moderator carry on under them; the rest go with the account.
  FOR _heir IN
    SELECT DISTINCT ON (g.id) g.id AS group_id, m.user_id FROM public.community_groups g
    JOIN public.community_group_members m ON m.group_id = g.id AND m.role = 'moderator' AND m.status = 'active' AND m.user_id <> _uid
    WHERE g.created_by = _uid ORDER BY g.id, m.created_at
  LOOP
    UPDATE public.community_groups SET created_by = _heir.user_id WHERE id = _heir.group_id;
    UPDATE public.community_group_members SET role = 'owner' WHERE group_id = _heir.group_id AND user_id = _heir.user_id;
  END LOOP;
  FOR _table IN SELECT * FROM public.personal_tables() LOOP
    EXECUTE format('DELETE FROM public.%I t WHERE %s', _table.name, public.owner_condition(_table.owner_columns)) USING _uid;
  END LOOP;
  -- Kept for a child, so deleting and starting again doesn't get round the age limit.
  DELETE FROM public.account_private WHERE user_id = _uid AND NOT public.is_underage(_uid);
  INSERT INTO public.deleted_accounts (user_id) VALUES (_uid) ON CONFLICT (user_id) DO UPDATE SET deleted_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.restart_account()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  DELETE FROM public.deleted_accounts WHERE user_id = auth.uid();
END $$;

-- As before, except it no longer recreates an account its owner deleted.
CREATE OR REPLACE FUNCTION public.ensure_profile()
RETURNS public.profiles LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid UUID := auth.uid();
  meta JSONB;
  mail TEXT;
  base TEXT;
  candidate TEXT;
  n INT := 0;
  result public.profiles;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_accounts WHERE user_id = uid) THEN RETURN NULL; END IF;
  SELECT * INTO result FROM public.profiles WHERE id = uid;
  IF FOUND THEN
    INSERT INTO public.wallets (user_id) VALUES (uid) ON CONFLICT (user_id) DO NOTHING;
    RETURN result;
  END IF;
  SELECT raw_user_meta_data, email INTO meta, mail FROM auth.users WHERE id = uid;
  base := lower(regexp_replace(COALESCE(meta->>'username', split_part(mail, '@', 1), 'user'), '[^a-zA-Z0-9_.]', '', 'g'));
  IF char_length(base) < 3 THEN base := 'user_' || substr(uid::text, 1, 8); END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate) LOOP
    n := n + 1; candidate := base || n::text;
  END LOOP;
  INSERT INTO public.profiles (id, username, full_name, avatar_url)
  VALUES (uid, candidate, COALESCE(meta->>'full_name', meta->>'name', ''), COALESCE(meta->>'avatar_url', meta->>'picture', ''))
  RETURNING * INTO result;
  INSERT INTO public.wallets (user_id) VALUES (uid) ON CONFLICT (user_id) DO NOTHING;
  RETURN result;
END $$;

DO $$
DECLARE
  _function TEXT;
BEGIN
  FOREACH _function IN ARRAY ARRAY[
    'my_account_status(text)', 'confirm_account(date, text)', 'submit_appeal(text)', 'report_content(text, uuid, text, text)',
    'moderation_reports(boolean)', 'moderate_report(uuid, text, integer)', 'lift_suspension(uuid)', 'moderation_open_appeals()',
    'review_appeal(uuid, boolean)', 'export_my_data()', 'my_media_urls()', 'delete_my_account()', 'restart_account()'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || _function || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || _function || ' TO authenticated';
  END LOOP;
END $$;
