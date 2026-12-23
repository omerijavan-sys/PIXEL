-- Closes the gaps left by pixel_safety: files of removed content, private birthdays,
-- live stream reports, a device list with sign-in alerts, and deactivating an account.

-- ── Deactivation ────────────────────────────────────────────────────────
-- Not secret: other people's lists use it to leave the person out.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_deactivated BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.can_view_profile(_profile_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN p.id = auth.uid() THEN true
      WHEN public.is_suspended(p.id) OR public.is_underage(p.id) OR p.is_deactivated THEN false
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

CREATE OR REPLACE FUNCTION public.shows_content_of(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _user_id IS NOT DISTINCT FROM auth.uid() OR NOT (public.is_suspended(_user_id) OR public.is_underage(_user_id)
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user_id AND p.is_deactivated));
$$;

CREATE OR REPLACE FUNCTION public.can_participate()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT NOT public.is_suspended(auth.uid()) AND NOT public.is_underage(auth.uid())
    AND NOT EXISTS (SELECT 1 FROM public.deleted_accounts d WHERE d.user_id = auth.uid())
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_deactivated);
$$;

CREATE OR REPLACE FUNCTION public.my_account_status(_terms_version TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR NOT public.second_factor_ok() THEN NULL ELSE jsonb_build_object(
    'deleted', EXISTS (SELECT 1 FROM public.deleted_accounts d WHERE d.user_id = auth.uid()),
    'deactivated', EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_deactivated),
    'has_birth_date', EXISTS (SELECT 1 FROM public.account_private a WHERE a.user_id = auth.uid()),
    'terms_accepted', EXISTS (SELECT 1 FROM public.account_private a WHERE a.user_id = auth.uid() AND a.terms_version = _terms_version),
    'too_young', public.is_underage(auth.uid()),
    'suspension', (SELECT jsonb_build_object('reason', s.reason, 'until', s.suspended_until) FROM public.account_suspensions s
                   WHERE s.user_id = auth.uid() AND public.is_suspended(auth.uid())),
    'appeal', (SELECT a.status FROM public.moderation_appeals a WHERE a.user_id = auth.uid() ORDER BY a.created_at DESC LIMIT 1)
  ) END;
$$;

-- A function, because people who can't take part can't edit their profile, which includes switching back on.
CREATE OR REPLACE FUNCTION public.set_deactivated(_deactivated BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  UPDATE public.profiles SET is_deactivated = _deactivated WHERE id = auth.uid();
  IF _deactivated THEN
    UPDATE public.live_streams SET status = 'ended', ended_at = now() WHERE host_id = auth.uid() AND status IN ('starting', 'live');
  END IF;
END $$;

-- ── Birthdays ───────────────────────────────────────────────────────────
-- Anyone can read profiles, so a birthday kept there ignored its own privacy setting.
CREATE TABLE IF NOT EXISTS public.birthdays (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  birthday DATE NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'friends' CHECK (visibility IN ('friends', 'public', 'hidden'))
);
ALTER TABLE public.birthdays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.birthdays FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.birthdays TO authenticated;
DROP POLICY IF EXISTS "People manage their own birthday" ON public.birthdays;
CREATE POLICY "People manage their own birthday" ON public.birthdays FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Two-factor code required" ON public.birthdays;
CREATE POLICY "Two-factor code required" ON public.birthdays AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Older app versions still save to profiles; move what they save before it can be read.
CREATE OR REPLACE FUNCTION public.keep_birthday_private()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.birthdays (user_id, birthday, visibility)
  VALUES (NEW.id, NEW.birthday, CASE WHEN NEW.birthday_visibility IN ('friends', 'public', 'hidden') THEN NEW.birthday_visibility ELSE 'friends' END)
  ON CONFLICT (user_id) DO UPDATE SET birthday = EXCLUDED.birthday, visibility = EXCLUDED.visibility;
  NEW.birthday := NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.keep_birthday_private() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS keep_birthday_private ON public.profiles;
CREATE TRIGGER keep_birthday_private BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW WHEN (NEW.birthday IS NOT NULL) EXECUTE FUNCTION public.keep_birthday_private();
UPDATE public.profiles SET birthday = birthday WHERE birthday IS NOT NULL;

-- The year is left out (always 2000): friends get the day, not the age.
CREATE OR REPLACE FUNCTION public.get_upcoming_birthdays(_days INTEGER DEFAULT 30)
RETURNS TABLE (id UUID, username TEXT, full_name TEXT, avatar_url TEXT, birthday DATE, days_until INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.username, p.full_name, p.avatar_url,
    make_date(2000, extract(month FROM b.birthday)::int, extract(day FROM b.birthday)::int),
    (CASE WHEN n.this_year >= current_date THEN n.this_year ELSE n.next_year END - current_date)::int
  FROM public.birthdays b
  JOIN public.profiles p ON p.id = b.user_id
  CROSS JOIN LATERAL (SELECT extract(year FROM current_date)::int - extract(year FROM b.birthday)::int AS years) y
  CROSS JOIN LATERAL (SELECT (b.birthday + make_interval(years => y.years))::date AS this_year,
    (b.birthday + make_interval(years => y.years + 1))::date AS next_year) n
  WHERE auth.uid() IS NOT NULL AND public.second_factor_ok()
    AND p.id <> auth.uid()
    AND (b.visibility = 'public' OR (b.visibility = 'friends' AND public.are_friends(auth.uid(), p.id)))
    AND public.can_view_profile(p.id)
    AND CASE WHEN n.this_year >= current_date THEN n.this_year ELSE n.next_year END - current_date <= GREATEST(_days, 1)
  ORDER BY 6, p.username;
$$;

-- ── Devices and sign-in alerts ──────────────────────────────────────────
-- The login is shared with Primegram X, so its sign-ins are listed too.
CREATE OR REPLACE FUNCTION public.device_label(_user_agent TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN coalesce(_user_agent, '') !~ 'Mozilla' THEN 'Unknown device' ELSE
    CASE
      WHEN _user_agent ~ '; wv\)' THEN 'App' WHEN _user_agent ~ 'Edg' THEN 'Edge' WHEN _user_agent ~ 'OPR/|Opera' THEN 'Opera'
      WHEN _user_agent ~ 'SamsungBrowser' THEN 'Samsung Internet' WHEN _user_agent ~ 'Firefox|FxiOS' THEN 'Firefox'
      WHEN _user_agent ~ 'Chrome|CriOS' THEN 'Chrome' WHEN _user_agent ~ 'Safari' THEN 'Safari' ELSE 'Browser'
    END || CASE
      WHEN _user_agent ~ 'Android' THEN ' on Android' WHEN _user_agent ~ 'iPhone' THEN ' on iPhone' WHEN _user_agent ~ 'iPad' THEN ' on iPad'
      WHEN _user_agent ~ 'Windows' THEN ' on Windows' WHEN _user_agent ~ 'CrOS' THEN ' on ChromeOS'
      WHEN _user_agent ~ 'Macintosh' THEN ' on Mac' WHEN _user_agent ~ 'Linux' THEN ' on Linux' ELSE ''
    END END;
$$;
REVOKE ALL ON FUNCTION public.device_label(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_devices()
RETURNS TABLE (id UUID, device TEXT, signed_in_at TIMESTAMPTZ, last_active TIMESTAMPTZ, is_current BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  RETURN QUERY SELECT s.id, public.device_label(s.user_agent), s.created_at,
      greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC'), s.id::text IS NOT DISTINCT FROM auth.jwt()->>'session_id'
    FROM auth.sessions s WHERE s.user_id = auth.uid() AND (s.not_after IS NULL OR s.not_after > now())
    ORDER BY 5 DESC, 4 DESC LIMIT 100;
END $$;

-- One device, or every device but this one when no id is given.
CREATE OR REPLACE FUNCTION public.sign_out_device(_session_id UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _current TEXT := auth.jwt()->>'session_id';
BEGIN
  IF _uid IS NULL OR _current IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _session_id::text = _current THEN RAISE EXCEPTION 'Use Sign out for the device you are on'; END IF;
  -- Stop its notifications as well. Only the browser type links the two, so this device may be caught too; the app registers it again.
  DELETE FROM public.push_subscriptions p WHERE p.user_id = _uid AND (_session_id IS NULL OR p.user_agent IS NULL
    OR p.user_agent = (SELECT left(s.user_agent, 300) FROM auth.sessions s WHERE s.id = _session_id AND s.user_id = _uid));
  DELETE FROM auth.sessions s WHERE s.user_id = _uid AND s.id::text <> _current AND (_session_id IS NULL OR s.id = _session_id);
END $$;

CREATE TABLE IF NOT EXISTS public.sign_in_checks (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.sign_in_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sign_in_checks FROM PUBLIC, anon, authenticated;
INSERT INTO public.sign_in_checks (user_id) SELECT p.id FROM public.profiles p ON CONFLICT DO NOTHING;

-- Called whenever the app opens, on any device, so a new sign-in is announced to all of them.
CREATE OR REPLACE FUNCTION public.check_sign_ins()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _since TIMESTAMPTZ;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RETURN; END IF;
  -- A new member's first sign-in is not news.
  INSERT INTO public.sign_in_checks (user_id) VALUES (_uid) ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN; END IF;
  SELECT checked_at INTO _since FROM public.sign_in_checks WHERE user_id = _uid FOR UPDATE;
  INSERT INTO public.notifications (user_id, type, title, body)
    SELECT _uid, 'sign_in', 'New sign-in to your account',
      public.device_label(s.user_agent) || '. Not you? Sign that device out in Privacy & Security and change your password.'
    FROM auth.sessions s WHERE s.user_id = _uid AND s.created_at > _since ORDER BY s.created_at DESC LIMIT 5;
  UPDATE public.sign_in_checks SET checked_at = greatest(_since,
    (SELECT max(s.created_at) FROM auth.sessions s WHERE s.user_id = _uid)) WHERE user_id = _uid;
END $$;

-- ── Files of removed content ────────────────────────────────────────────
-- The pixel-media Worker asks removal_allowed() before it lets a moderator remove someone's file.
CREATE TABLE IF NOT EXISTS public.removed_files (
  bucket TEXT NOT NULL,
  path TEXT NOT NULL,
  hold BOOLEAN NOT NULL DEFAULT false, -- child safety: taken offline but kept as evidence
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at TIMESTAMPTZ,
  PRIMARY KEY (bucket, path)
);
ALTER TABLE public.removed_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.removed_files FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.files_to_remove()
RETURNS TABLE (bucket TEXT, path TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN QUERY SELECT f.bucket, f.path FROM public.removed_files f WHERE f.done_at IS NULL ORDER BY f.created_at LIMIT 100;
END $$;

CREATE OR REPLACE FUNCTION public.removal_allowed(_bucket TEXT, _path TEXT)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN (SELECT CASE WHEN f.hold THEN 'hold' ELSE 'delete' END FROM public.removed_files f
    WHERE f.bucket = _bucket AND f.path = _path AND f.done_at IS NULL);
END $$;

CREATE OR REPLACE FUNCTION public.file_removed(_bucket TEXT, _path TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  UPDATE public.removed_files SET done_at = now() WHERE bucket = _bucket AND path = _path;
END $$;

-- ── Reporting live streams and their chat ───────────────────────────────
CREATE OR REPLACE FUNCTION public.report_table(_type TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages'
    WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
    WHEN 'live_stream' THEN 'live_streams' WHEN 'live_message' THEN 'live_stream_messages'
  END;
$$;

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
END $$;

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
    -- The row is about to go, so note which of the author's files it used. A moderator's app then removes them.
    EXECUTE format('INSERT INTO public.removed_files (bucket, path, hold)
        SELECT DISTINCT m[1], m[2], $3 FROM public.%I t, regexp_matches(to_jsonb(t)::text, $2, ''g'') m WHERE t.id = $1
        ON CONFLICT (bucket, path) DO UPDATE SET hold = removed_files.hold OR EXCLUDED.hold, done_at = NULL', public.report_table(_report.content_type))
      USING _report.content_id, '/m/(posts|reels|avatars)/(' || _report.target_user_id || '/[^"\s\\<>?#]+)',
        EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_type = _report.content_type AND r.content_id = _report.content_id AND r.reason = 'child_safety');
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
    UPDATE public.live_streams SET status = 'ended', ended_at = now() WHERE host_id = _report.target_user_id AND status IN ('starting', 'live');
  ELSIF _action IS DISTINCT FROM 'dismiss' THEN
    RAISE EXCEPTION 'Unknown action';
  END IF;
  UPDATE public.content_reports SET status = CASE WHEN _action = 'dismiss' THEN 'dismissed' ELSE 'resolved' END
    WHERE content_type = _report.content_type AND content_id = _report.content_id AND status IN ('pending', 'reviewing');
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, content_type, content_id, snapshot, note)
  VALUES (auth.uid(), _report.target_user_id, _action, _report.content_type, _report.content_id, _report.snapshot,
    CASE WHEN _action = 'suspend' THEN coalesce(_days || ' days', 'until lifted') END);
END $$;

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
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('birthdays', ARRAY['user_id'], true), ('sign_in_checks', ARRAY['user_id'], false), ('profiles', ARRAY['id'], true);
$$;

REVOKE ALL ON FUNCTION public.set_deactivated(BOOLEAN), public.get_upcoming_birthdays(INTEGER), public.my_devices(), public.sign_out_device(UUID), public.check_sign_ins(),
  public.files_to_remove(), public.removal_allowed(TEXT, TEXT), public.file_removed(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_deactivated(BOOLEAN), public.get_upcoming_birthdays(INTEGER), public.my_devices(), public.sign_out_device(UUID), public.check_sign_ins(),
  public.files_to_remove(), public.removal_allowed(TEXT, TEXT), public.file_removed(TEXT, TEXT) TO authenticated;
