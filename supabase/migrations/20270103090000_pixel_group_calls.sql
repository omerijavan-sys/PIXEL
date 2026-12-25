-- Voice and video calls in group chats. Phones connect straight to each other, so a call is kept small:
-- up to 8 people by voice, 4 by video.

-- The call going on in a group. The row goes when the last person leaves; nothing about it is kept.
CREATE TABLE IF NOT EXISTS public.group_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL UNIQUE REFERENCES public.chat_groups(id) ON DELETE CASCADE,
  started_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now() -- moves when someone joins, leaves or mutes, so phones know to look again
);
CREATE INDEX IF NOT EXISTS group_calls_started_by_idx ON public.group_calls (started_by);
ALTER TABLE public.group_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.group_calls TO authenticated;
DROP POLICY IF EXISTS "Members see their group's call" ON public.group_calls;
CREATE POLICY "Members see their group's call" ON public.group_calls FOR SELECT TO authenticated USING (public.in_chat_group(group_id));
DROP POLICY IF EXISTS "Two-factor code required" ON public.group_calls;
CREATE POLICY "Two-factor code required" ON public.group_calls AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Who is in it, on one device each. Read only through the functions below.
CREATE TABLE IF NOT EXISTS public.group_call_people (
  call_id UUID NOT NULL REFERENCES public.group_calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session UUID NOT NULL,
  muted BOOLEAN NOT NULL DEFAULT false,
  camera BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(), -- phones check in every 10 seconds; after 75 of silence they are out
  PRIMARY KEY (call_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_call_people_user_idx ON public.group_call_people (user_id);
ALTER TABLE public.group_call_people ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_call_people FROM PUBLIC, anon, authenticated;

-- What two phones tell each other to connect. Only the one it is for can read it.
CREATE TABLE IF NOT EXISTS public.group_call_signals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  call_id UUID NOT NULL REFERENCES public.group_calls(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  from_session UUID NOT NULL,
  to_session UUID NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_call_signals_to_idx ON public.group_call_signals (to_session, id);
CREATE INDEX IF NOT EXISTS group_call_signals_call_idx ON public.group_call_signals (call_id, created_at);
CREATE INDEX IF NOT EXISTS group_call_signals_sender_idx ON public.group_call_signals (sender_id);
CREATE INDEX IF NOT EXISTS group_call_signals_recipient_idx ON public.group_call_signals (recipient_id);
ALTER TABLE public.group_call_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_call_signals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.group_call_signals TO authenticated;
DROP POLICY IF EXISTS "Only for whom it is meant" ON public.group_call_signals;
CREATE POLICY "Only for whom it is meant" ON public.group_call_signals FOR SELECT TO authenticated USING (recipient_id = auth.uid());
DROP POLICY IF EXISTS "Two-factor code required" ON public.group_call_signals;
CREATE POLICY "Two-factor code required" ON public.group_call_signals AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_calls') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_calls;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_call_signals') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_call_signals;
  END IF;
END $$;

-- However someone goes (they hang up, lose their connection, leave the group or delete their account),
-- the others hear about it, and the call ends with its last person.
CREATE OR REPLACE FUNCTION public.after_group_call_left()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.group_calls WHERE id = OLD.call_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.group_call_people WHERE call_id = OLD.call_id) THEN
    UPDATE public.group_calls SET changed_at = clock_timestamp() WHERE id = OLD.call_id;
  ELSE
    DELETE FROM public.group_calls WHERE id = OLD.call_id;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS after_group_call_left ON public.group_call_people;
CREATE TRIGGER after_group_call_left AFTER DELETE ON public.group_call_people FOR EACH ROW EXECUTE FUNCTION public.after_group_call_left();

CREATE OR REPLACE FUNCTION public.leave_call_with_group()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.group_calls WHERE group_id = OLD.group_id FOR UPDATE;
  DELETE FROM public.group_call_people p USING public.group_calls c WHERE c.id = p.call_id AND c.group_id = OLD.group_id AND p.user_id = OLD.user_id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS leave_call_with_group ON public.chat_group_members;
CREATE TRIGGER leave_call_with_group AFTER DELETE ON public.chat_group_members FOR EACH ROW EXECUTE FUNCTION public.leave_call_with_group();

-- Joins the group's call. With _type, starts one if there is none, and rings the others.
-- _session is this device's visit to the call; joining from another device takes over.
CREATE OR REPLACE FUNCTION public.join_group_call(_group UUID, _session UUID, _type TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _call public.group_calls; _new BOOLEAN := false; _ring UUID[]; _most INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  IF NOT public.in_chat_group(_group) THEN RAISE EXCEPTION 'You''re not in this group'; END IF;
  IF _session IS NULL OR _type NOT IN ('audio', 'video') THEN RAISE EXCEPTION 'That call can''t be started'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('group-call' || _group::text, 0));
  -- Everywhere: the call first, then its people, so two phones never wait for each other.
  PERFORM 1 FROM public.group_calls WHERE group_id = _group FOR UPDATE;
  DELETE FROM public.group_call_people p USING public.group_calls c WHERE c.id = p.call_id AND c.group_id = _group AND p.seen_at < now() - INTERVAL '75 seconds';
  SELECT * INTO _call FROM public.group_calls WHERE group_id = _group FOR UPDATE;
  IF NOT FOUND THEN
    IF _type IS NULL THEN RAISE EXCEPTION 'That call has ended'; END IF;
    INSERT INTO public.group_calls (group_id, started_by, call_type) VALUES (_group, _uid, _type) RETURNING * INTO _call;
    _new := true;
  END IF;
  -- Nobody ends up talking with someone they blocked.
  IF EXISTS (SELECT 1 FROM public.group_call_people p JOIN public.blocked_users b ON b.blocker_id = _uid AND b.blocked_id = p.user_id WHERE p.call_id = _call.id) THEN
    RAISE EXCEPTION 'Someone you blocked is in this call';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_call_people p WHERE p.call_id = _call.id AND p.user_id <> _uid AND public.users_block_each_other(p.user_id, _uid)) THEN
    RAISE EXCEPTION 'You can''t join this call right now';
  END IF;
  _most := CASE _call.call_type WHEN 'video' THEN 4 ELSE 8 END;
  IF (SELECT count(*) FROM public.group_call_people p WHERE p.call_id = _call.id AND p.user_id <> _uid) >= _most THEN
    RAISE EXCEPTION 'This call is full. % people is the most for a % call.', _most, CASE _call.call_type WHEN 'video' THEN 'video' ELSE 'voice' END;
  END IF;
  INSERT INTO public.group_call_people (call_id, user_id, session, camera) VALUES (_call.id, _uid, _session, _call.call_type = 'video')
    ON CONFLICT (call_id, user_id) DO UPDATE SET session = _session, muted = false, camera = EXCLUDED.camera, joined_at = clock_timestamp(), seen_at = now();
  UPDATE public.group_calls SET changed_at = clock_timestamp() WHERE id = _call.id;
  UPDATE public.notifications SET read = true WHERE user_id = _uid AND chat_group_id = _group AND type = 'group_call' AND NOT read;

  IF _new THEN
    -- Rings whoever takes this person's calls and hasn't muted the group. The others can still join from the group.
    -- The notice is what makes phones ring, one per group, and not again within a minute.
    _ring := ARRAY(SELECT m.user_id FROM public.chat_group_members m JOIN public.profiles p ON p.id = m.user_id
      WHERE m.group_id = _group AND m.user_id <> _uid AND NOT m.muted AND NOT p.is_deactivated
        AND public.accepts_my_call(m.user_id) AND NOT public.users_block_each_other(m.user_id, _uid)
        AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = m.user_id AND n.chat_group_id = _group AND n.type = 'group_call' AND n.created_at > now() - INTERVAL '1 minute'));
    DELETE FROM public.notifications n WHERE n.chat_group_id = _group AND n.type = 'group_call' AND n.user_id = ANY (_ring);
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, chat_group_id)
      SELECT person, _uid, 'group_call', g.name, '@' || p.username || ' started a ' || CASE _call.call_type WHEN 'video' THEN 'video' ELSE 'voice' END || ' call', _group
      FROM unnest(_ring) person, public.chat_groups g, public.profiles p WHERE g.id = _group AND p.id = _uid;
  END IF;
  RETURN jsonb_build_object('id', _call.id, 'call_type', _call.call_type, 'started', _new);
END $$;

-- Checks in, and returns who is in the call. NULL once this device is no longer in it.
CREATE OR REPLACE FUNCTION public.group_call_check_in(_call UUID, _session UUID, _muted BOOLEAN, _camera BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _was public.group_call_people;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  SELECT * INTO _was FROM public.group_call_people WHERE call_id = _call AND user_id = _uid AND session = _session;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.group_calls WHERE id = _call FOR UPDATE;
  IF NOT public.can_participate() THEN
    DELETE FROM public.group_call_people WHERE call_id = _call AND user_id = _uid;
    RETURN NULL;
  END IF;
  UPDATE public.group_call_people SET seen_at = now(), muted = coalesce(_muted, muted), camera = coalesce(_camera, camera) WHERE call_id = _call AND user_id = _uid AND session = _session;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF _was.muted <> coalesce(_muted, _was.muted) OR _was.camera <> coalesce(_camera, _was.camera) THEN
    UPDATE public.group_calls SET changed_at = clock_timestamp() WHERE id = _call;
  END IF;
  DELETE FROM public.group_call_people WHERE call_id = _call AND seen_at < now() - INTERVAL '75 seconds';
  DELETE FROM public.group_call_signals WHERE call_id = _call AND created_at < now() - INTERVAL '2 minutes';
  RETURN (SELECT jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
      'session', x.session, 'muted', x.muted, 'camera', x.camera) ORDER BY x.joined_at)
    FROM public.group_call_people x JOIN public.profiles p ON p.id = x.user_id WHERE x.call_id = _call);
END $$;

-- Passes connection details to one other phone in the same call.
CREATE OR REPLACE FUNCTION public.send_call_signal(_call UUID, _session UUID, _to UUID, _payload JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _recipient UUID;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.group_call_people WHERE call_id = _call AND user_id = _uid AND session = _session) THEN RAISE EXCEPTION 'You''re not in this call'; END IF;
  IF _payload IS NULL OR octet_length(_payload::text) > 60000 THEN RAISE EXCEPTION 'That can''t be sent'; END IF;
  SELECT user_id INTO _recipient FROM public.group_call_people WHERE call_id = _call AND session = _to AND user_id <> _uid;
  IF NOT FOUND THEN RETURN; END IF; -- they just left
  INSERT INTO public.group_call_signals (call_id, sender_id, recipient_id, from_session, to_session, payload) VALUES (_call, _uid, _recipient, _session, _to, _payload);
END $$;

CREATE OR REPLACE FUNCTION public.leave_group_call(_call UUID, _session UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.group_calls WHERE id = _call FOR UPDATE;
  DELETE FROM public.group_call_people WHERE call_id = _call AND user_id = auth.uid() AND session = _session;
END $$;

-- Calls going on in your groups.
CREATE OR REPLACE FUNCTION public.my_group_calls()
RETURNS TABLE (id UUID, group_id UUID, group_name TEXT, call_type TEXT, started_by TEXT, people BIGINT, joined BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id, c.group_id, g.name, c.call_type, s.username, count(*), bool_or(x.user_id = m.user_id)
  FROM public.chat_group_members m JOIN public.group_calls c ON c.group_id = m.group_id JOIN public.chat_groups g ON g.id = c.group_id
  JOIN public.profiles s ON s.id = c.started_by
  JOIN public.group_call_people x ON x.call_id = c.id AND x.seen_at > now() - INTERVAL '75 seconds'
  WHERE m.user_id = auth.uid() AND public.second_factor_ok()
  GROUP BY c.id, g.name, s.username;
$$;

REVOKE ALL ON FUNCTION public.after_group_call_left(), public.leave_call_with_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.join_group_call(UUID, UUID, TEXT), public.group_call_check_in(UUID, UUID, BOOLEAN, BOOLEAN),
  public.send_call_signal(UUID, UUID, UUID, JSONB), public.leave_group_call(UUID, UUID), public.my_group_calls() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group_call(UUID, UUID, TEXT), public.group_call_check_in(UUID, UUID, BOOLEAN, BOOLEAN),
  public.send_call_signal(UUID, UUID, UUID, JSONB), public.leave_group_call(UUID, UUID), public.my_group_calls() TO authenticated;

-- Notices that make a phone ring come only from the database, so nobody can fake them.
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request', 'group_invite', 'group_message', 'group_call', 'call', 'tag', 'comment_reaction') OR (type = 'message' AND public.can_message_freely(user_id)));

-- As before, and now with group calls.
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
    ('contact_settings', ARRAY['user_id'], true),
    ('message_choices', ARRAY['user_id', 'other_id'], false),
    ('chat_group_invites', ARRAY['user_id', 'invited_by'], false),
    ('post_tags', ARRAY['user_id'], true), ('hidden_posts', ARRAY['user_id'], true),
    ('comment_reactions', ARRAY['user_id'], true), ('reel_comment_reactions', ARRAY['user_id'], true),
    ('group_calls', ARRAY['started_by'], true), ('group_call_people', ARRAY['user_id'], true), ('group_call_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('profiles', ARRAY['id'], true);
$function$;
