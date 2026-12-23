-- Server side of four fixes: two-factor sign-in, message tampering, reel views
-- and event invites.

-- ── Two-factor sign-in ──────────────────────────────────────────────────
-- False when the caller has an authenticator app but this session has only
-- given the password. The app asks for the code; this stops anyone skipping it
-- by calling the API directly.
CREATE OR REPLACE FUNCTION public.second_factor_ok()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    OR NOT EXISTS (
      SELECT 1 FROM auth.mfa_factors f
      WHERE f.user_id = auth.uid() AND f.status = 'verified' AND f.factor_type = 'totp'
    );
$$;
REVOKE ALL ON FUNCTION public.second_factor_ok() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.second_factor_ok() TO authenticated;

-- Restrictive policies are ANDed with the existing ones, so they only take
-- access away. The sub-select makes Postgres check once per query, not per row.
DO $$
DECLARE
  _table TEXT;
BEGIN
  FOREACH _table IN ARRAY ARRAY[
    'admin_users', 'album_posts', 'albums', 'blocked_users', 'call_sessions', 'chat_group_members', 'chat_groups',
    'close_friends', 'comments', 'community_group_members', 'community_group_posts', 'community_groups',
    'content_reports', 'event_rsvps', 'events', 'follow_requests', 'follows', 'friend_requests', 'friendships',
    'fundraiser_pledges', 'fundraisers', 'group_messages', 'job_listings', 'likes', 'live_stream_messages',
    'live_stream_signals', 'live_stream_viewers', 'live_streams', 'marketplace_listings', 'message_reactions',
    'messages', 'notifications', 'page_admins', 'page_followers', 'page_post_views', 'page_posts', 'pages',
    'pixel_verification_requests', 'playlist_songs', 'playlists', 'poll_votes', 'posts', 'profile_details',
    'profile_experiences', 'profiles', 'push_subscriptions', 'reel_comments', 'reel_likes', 'reels', 'saved_posts',
    'stories', 'story_highlight_items', 'story_highlights', 'story_reactions', 'story_replies', 'story_views', 'wallets'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Two-factor code required" ON public.%I', _table);
    EXECUTE format(
      'CREATE POLICY "Two-factor code required" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()))', _table);
  END LOOP;
END $$;

-- ── Messages ────────────────────────────────────────────────────────────
-- The recipient could rewrite a message's text, sender or time. The only
-- change they need is marking it read.
REVOKE UPDATE ON public.messages FROM anon, authenticated;
GRANT UPDATE (read_at) ON public.messages TO authenticated;

-- ── Reel views ──────────────────────────────────────────────────────────
-- One view per person per reel, never the creator's own.
CREATE TABLE IF NOT EXISTS public.reel_views (
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (reel_id, viewer_id)
);
CREATE INDEX IF NOT EXISTS reel_views_viewer_idx ON public.reel_views(viewer_id);
-- No policies: written only by the function below.
ALTER TABLE public.reel_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reel_views FROM anon, authenticated;

-- Records the caller's view and returns the reel's view count.
CREATE OR REPLACE FUNCTION public.record_reel_view(_reel_id UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _owner UUID;
  _views INTEGER;
BEGIN
  SELECT r.user_id, coalesce(r.views, 0) INTO _owner, _views FROM public.reels r WHERE r.id = _reel_id;
  IF _owner IS NULL OR auth.uid() IS NULL OR NOT public.can_view_reel(_reel_id) THEN RETURN NULL; END IF;
  IF _owner = auth.uid() THEN RETURN _views; END IF;
  INSERT INTO public.reel_views (reel_id, viewer_id) VALUES (_reel_id, auth.uid()) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    UPDATE public.reels SET views = coalesce(views, 0) + 1 WHERE id = _reel_id RETURNING views INTO _views;
  END IF;
  RETURN _views;
END $$;
REVOKE ALL ON FUNCTION public.record_reel_view(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_reel_view(UUID) TO authenticated;

-- ── Event invites ───────────────────────────────────────────────────────
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS event_id UUID REFERENCES public.events(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notifications_event_idx ON public.notifications(event_id) WHERE event_id IS NOT NULL;

-- Tells someone they were invited. Only people connected to the host are
-- notified, so invites can't be used to push messages to strangers.
CREATE OR REPLACE FUNCTION public.notify_event_invite()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _host UUID;
  _title TEXT;
BEGIN
  SELECT e.host_id, e.title INTO _host, _title FROM public.events e WHERE e.id = NEW.event_id;
  IF public.notification_suppressed(NEW.user_id, _host) THEN RETURN NEW; END IF;
  IF NOT public.are_friends(_host, NEW.user_id) AND NOT EXISTS (
    SELECT 1 FROM public.follows f
    WHERE (f.follower_id = _host AND f.following_id = NEW.user_id)
       OR (f.follower_id = NEW.user_id AND f.following_id = _host)
  ) THEN RETURN NEW; END IF;
  DELETE FROM public.notifications WHERE type = 'event_invite' AND event_id = NEW.event_id AND user_id = NEW.user_id;
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, event_id)
  VALUES (NEW.user_id, _host, 'event_invite', public.notification_actor_name(_host) || ' invited you to an event',
          public.notification_snippet(_title, 100), NEW.event_id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notify_event_invite() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_event_invite ON public.event_rsvps;
CREATE TRIGGER notify_event_invite
  AFTER INSERT ON public.event_rsvps
  FOR EACH ROW WHEN (NEW.status = 'invited') EXECUTE FUNCTION public.notify_event_invite();
