-- Message requests: what a stranger writes waits until the person accepts it.
-- A chat is open to someone if the person follows them, is their friend, has written to them, or accepted their request.

CREATE TABLE IF NOT EXISTS public.message_choices (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  other_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  choice TEXT NOT NULL CHECK (choice IN ('accepted', 'declined')),
  PRIMARY KEY (user_id, other_id)
);
-- Only the functions below read or change it: nobody may find out that they were declined.
ALTER TABLE public.message_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_choices FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS messages_receiver_sender_idx ON public.messages (receiver_id, sender_id, created_at);
CREATE INDEX IF NOT EXISTS messages_sender_receiver_idx ON public.messages (sender_id, receiver_id, created_at);

-- Chats from before message requests stay as they are, for both people.
INSERT INTO public.message_choices (user_id, other_id, choice)
  SELECT DISTINCT p.a, p.b, 'accepted' FROM (
    SELECT sender_id AS a, receiver_id AS b FROM public.messages UNION SELECT receiver_id, sender_id FROM public.messages
  ) p JOIN public.profiles x ON x.id = p.a JOIN public.profiles y ON y.id = p.b
  WHERE p.a <> p.b
ON CONFLICT DO NOTHING;

-- As before, and now with those choices. Left out of the export, which would show who declined you.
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
    ('profiles', ARRAY['id'], true);
$function$;

CREATE OR REPLACE FUNCTION public.chat_is_open(_owner UUID, _other UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT _owner = _other
    OR EXISTS (SELECT 1 FROM public.message_choices c WHERE c.user_id = _owner AND c.other_id = _other AND c.choice = 'accepted')
    OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _owner AND f.following_id = _other)
    OR public.are_friends(_owner, _other);
$$;
REVOKE ALL ON FUNCTION public.chat_is_open(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Until they accept, a stranger can send three messages of plain text. A trigger, so that many sent at once are counted too.
CREATE OR REPLACE FUNCTION public.check_message_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() OR public.users_block_each_other(NEW.sender_id, NEW.receiver_id)
    OR public.chat_is_open(NEW.receiver_id, NEW.sender_id) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.sender_id::text || NEW.receiver_id::text, 0));
  IF NEW.content ~ '^\s*\[(image|video|voice|gif)\]' THEN RAISE EXCEPTION 'You can send photos, videos and voice messages once they accept your request'; END IF;
  IF length(NEW.content) > 1000 THEN RAISE EXCEPTION 'Keep it under 1,000 characters until they accept your request'; END IF;
  IF (SELECT count(*) FROM public.messages m WHERE m.sender_id = NEW.sender_id AND m.receiver_id = NEW.receiver_id) >= 3 THEN
    RAISE EXCEPTION 'You can send more once they accept your request';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_message_request() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS check_message_request ON public.messages;
CREATE TRIGGER check_message_request BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.check_message_request();

-- Writing to someone opens the chat to them. If it isn't open to you yet, they hear about your request once, without its words.
CREATE OR REPLACE FUNCTION public.after_message_sent()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.sender_id = NEW.receiver_id THEN RETURN NULL; END IF;
  INSERT INTO public.message_choices AS c (user_id, other_id, choice) VALUES (NEW.sender_id, NEW.receiver_id, 'accepted')
    ON CONFLICT (user_id, other_id) DO UPDATE SET choice = 'accepted' WHERE c.choice <> 'accepted';
  IF NOT public.chat_is_open(NEW.receiver_id, NEW.sender_id)
    AND NOT EXISTS (SELECT 1 FROM public.message_choices c WHERE c.user_id = NEW.receiver_id AND c.other_id = NEW.sender_id)
    AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = NEW.receiver_id AND n.from_user_id = NEW.sender_id AND n.type = 'message_request') THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body)
      SELECT NEW.receiver_id, NEW.sender_id, 'message_request', '@' || p.username || ' wants to message you', 'Open it to accept or decline'
      FROM public.profiles p WHERE p.id = NEW.sender_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.after_message_sent() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS after_message_sent ON public.messages;
CREATE TRIGGER after_message_sent AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.after_message_sent();

-- The usual notice, which quotes the message, only goes out in an open chat.
CREATE OR REPLACE FUNCTION public.can_message_freely(_receiver UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND public.chat_is_open(_receiver, auth.uid());
$$;
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request') OR (type = 'message' AND public.can_message_freely(user_id)));

-- request: they wrote to you and wait for an answer. waiting: you wait for theirs, and can send `left` more.
CREATE OR REPLACE FUNCTION public.chat_state(_other UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL AND public.second_factor_ok() THEN jsonb_build_object(
    'request', NOT public.chat_is_open(auth.uid(), _other)
      AND EXISTS (SELECT 1 FROM public.messages m WHERE m.sender_id = _other AND m.receiver_id = auth.uid()),
    'waiting', NOT public.chat_is_open(_other, auth.uid()),
    'left', GREATEST(0, 3 - (SELECT count(*) FROM public.messages m WHERE m.sender_id = auth.uid() AND m.receiver_id = _other))
  ) END;
$$;

-- Everyone whose messages to you are waiting, newest first, and those you declined, which stay hidden.
CREATE OR REPLACE FUNCTION public.my_message_requests()
RETURNS TABLE (from_id UUID, declined BOOLEAN) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.sender_id, EXISTS (SELECT 1 FROM public.message_choices c WHERE c.user_id = auth.uid() AND c.other_id = m.sender_id AND c.choice = 'declined')
  FROM public.messages m
  WHERE m.receiver_id = auth.uid() AND public.second_factor_ok() AND NOT public.users_block_each_other(m.sender_id, m.receiver_id)
  GROUP BY m.sender_id
  HAVING NOT public.chat_is_open(auth.uid(), m.sender_id)
  ORDER BY max(m.created_at) DESC;
$$;

CREATE OR REPLACE FUNCTION public.answer_message_request(_from UUID, _accept BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.sender_id = _from AND m.receiver_id = auth.uid()) THEN
    RAISE EXCEPTION 'This request is no longer available';
  END IF;
  INSERT INTO public.message_choices (user_id, other_id, choice) VALUES (auth.uid(), _from, CASE WHEN _accept THEN 'accepted' ELSE 'declined' END)
    ON CONFLICT (user_id, other_id) DO UPDATE SET choice = EXCLUDED.choice;
  DELETE FROM public.notifications WHERE user_id = auth.uid() AND from_user_id = _from AND type = 'message_request';
END $$;

REVOKE ALL ON FUNCTION public.can_message_freely(UUID), public.chat_state(UUID), public.my_message_requests(), public.answer_message_request(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_message_freely(UUID), public.chat_state(UUID), public.my_message_requests(), public.answer_message_request(UUID, BOOLEAN) TO authenticated;
