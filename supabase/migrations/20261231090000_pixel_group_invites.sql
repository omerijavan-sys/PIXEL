-- Group chats: people are invited and choose whether to join. Also makes groups work at all: the rules for seeing a
-- group and for seeing its members each checked the other, so the database refused every request about groups.

CREATE OR REPLACE FUNCTION public.in_chat_group(_group UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m.group_id = _group AND m.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.in_chat_group(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.in_chat_group(UUID) TO authenticated;

-- Members can look; every change goes through the functions below.
DROP POLICY IF EXISTS "Members or creator can view groups" ON public.chat_groups;
DROP POLICY IF EXISTS "Authenticated users can create groups" ON public.chat_groups;
DROP POLICY IF EXISTS "Group creator can delete" ON public.chat_groups;
DROP POLICY IF EXISTS "Group creator can update" ON public.chat_groups;
DROP POLICY IF EXISTS "Members can view their groups" ON public.chat_groups;
CREATE POLICY "Members can view their groups" ON public.chat_groups FOR SELECT TO authenticated USING (public.in_chat_group(id));
DROP POLICY IF EXISTS "Members can view group members" ON public.chat_group_members;
DROP POLICY IF EXISTS "Group creator can add members" ON public.chat_group_members;
DROP POLICY IF EXISTS "Members can leave" ON public.chat_group_members;
CREATE POLICY "Members can view group members" ON public.chat_group_members FOR SELECT TO authenticated USING (public.in_chat_group(group_id));
REVOKE ALL ON public.chat_groups, public.chat_group_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.chat_groups, public.chat_group_members TO authenticated;

CREATE TABLE IF NOT EXISTS public.chat_group_invites (
  group_id UUID NOT NULL REFERENCES public.chat_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invited_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  declined BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS chat_group_invites_user_idx ON public.chat_group_invites (user_id);
CREATE INDEX IF NOT EXISTS chat_group_invites_inviter_idx ON public.chat_group_invites (invited_by, created_at);
-- Only the functions read or change it: the group sees "Invited" even after someone declined.
ALTER TABLE public.chat_group_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_group_invites FROM PUBLIC, anon, authenticated;

-- As before, and now with group invites. Left out of the export, which would show who declined.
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
    ('profiles', ARRAY['id'], true);
$function$;

-- When someone leaves, is removed or deletes their account: a group is never without an owner, and goes with its last member.
CREATE OR REPLACE FUNCTION public.after_group_member_left()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _next UUID;
BEGIN
  PERFORM 1 FROM public.chat_groups WHERE id = OLD.group_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT m.user_id INTO _next FROM public.chat_group_members m WHERE m.group_id = OLD.group_id ORDER BY m.joined_at, m.id LIMIT 1;
  IF _next IS NULL THEN DELETE FROM public.chat_groups WHERE id = OLD.group_id;
  ELSE UPDATE public.chat_groups SET created_by = _next WHERE id = OLD.group_id AND created_by = OLD.user_id; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.after_group_member_left() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS after_group_member_left ON public.chat_group_members;
CREATE TRIGGER after_group_member_left AFTER DELETE ON public.chat_group_members FOR EACH ROW EXECUTE FUNCTION public.after_group_member_left();

-- Only the group's owner invites. Blocked, deactivated and already invited people are skipped without an error.
-- Someone who declined can be asked again after a week.
CREATE OR REPLACE FUNCTION public.invite_to_chat_group(_group UUID, _people UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _person UUID; _quiet BOOLEAN; _asked INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  PERFORM 1 FROM public.chat_groups WHERE id = _group AND created_by = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the group''s owner can invite people'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('group-invites' || _uid::text, 0));
  FOR _person IN
    SELECT DISTINCT p.id FROM public.profiles p WHERE p.id = ANY(_people) AND p.id <> _uid AND NOT p.is_deactivated
      AND NOT public.users_block_each_other(_uid, p.id)
      AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m.group_id = _group AND m.user_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.chat_group_invites i WHERE i.group_id = _group AND i.user_id = p.id
        AND (NOT i.declined OR i.created_at > now() - INTERVAL '7 days'))
  LOOP
    IF (SELECT count(*) FROM public.chat_group_members m WHERE m.group_id = _group)
      + (SELECT count(*) FROM public.chat_group_invites i WHERE i.group_id = _group AND i.user_id <> _person) >= 50 THEN
      RAISE EXCEPTION 'A group chat can have up to 50 people';
    END IF;
    SELECT count(*) INTO _asked FROM public.chat_group_invites i WHERE i.invited_by = _uid AND i.created_at > now() - INTERVAL '1 day';
    IF _asked >= 100 THEN RAISE EXCEPTION 'You''ve invited a lot of people today. Try again tomorrow.'; END IF;
    -- Whoever declined this person's messages isn't asked either.
    _quiet := EXISTS (SELECT 1 FROM public.message_choices c WHERE c.user_id = _person AND c.other_id = _uid AND c.choice = 'declined');
    INSERT INTO public.chat_group_invites (group_id, user_id, invited_by, declined) VALUES (_group, _person, _uid, _quiet)
      ON CONFLICT (group_id, user_id) DO UPDATE SET invited_by = _uid, declined = _quiet, created_at = now();
    -- One notice at a time from the same person, and without the group's name, which they chose.
    IF NOT _quiet AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = _person AND n.from_user_id = _uid AND n.type = 'group_invite') THEN
      INSERT INTO public.notifications (user_id, from_user_id, type, title, body)
        SELECT _person, _uid, 'group_invite', '@' || p.username || ' invited you to a group chat', 'Open it to join or decline'
        FROM public.profiles p WHERE p.id = _uid;
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.create_chat_group(_name TEXT, _people UUID[])
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _id UUID;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  IF char_length(btrim(coalesce(_name, ''))) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Give the group a name of up to 60 characters'; END IF;
  INSERT INTO public.chat_groups (name, created_by) VALUES (btrim(_name), _uid) RETURNING id INTO _id;
  INSERT INTO public.chat_group_members (group_id, user_id) VALUES (_id, _uid);
  PERFORM public.invite_to_chat_group(_id, coalesce(_people, ARRAY[]::UUID[]));
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.my_group_invites()
RETURNS TABLE (group_id UUID, name TEXT, from_id UUID, from_username TEXT, from_avatar TEXT, members BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.group_id, g.name, p.id, p.username, p.avatar_url, (SELECT count(*) FROM public.chat_group_members m WHERE m.group_id = g.id)
  FROM public.chat_group_invites i JOIN public.chat_groups g ON g.id = i.group_id JOIN public.profiles p ON p.id = i.invited_by
  WHERE i.user_id = auth.uid() AND NOT i.declined AND public.second_factor_ok() AND NOT public.users_block_each_other(i.user_id, i.invited_by)
  ORDER BY i.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.answer_group_invite(_group UUID, _accept BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _from UUID;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  PERFORM 1 FROM public.chat_groups WHERE id = _group FOR UPDATE;
  SELECT i.invited_by INTO _from FROM public.chat_group_invites i WHERE i.group_id = _group AND i.user_id = _uid AND NOT i.declined
    AND NOT public.users_block_each_other(i.user_id, i.invited_by);
  IF _from IS NULL THEN RAISE EXCEPTION 'This invite is no longer available'; END IF;
  IF _accept THEN
    IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
    INSERT INTO public.chat_group_members (group_id, user_id) VALUES (_group, _uid) ON CONFLICT DO NOTHING;
    DELETE FROM public.chat_group_invites WHERE group_id = _group AND user_id = _uid;
  ELSE
    UPDATE public.chat_group_invites SET declined = true, created_at = now() WHERE group_id = _group AND user_id = _uid;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.chat_group_invites i WHERE i.user_id = _uid AND i.invited_by = _from AND NOT i.declined) THEN
    DELETE FROM public.notifications WHERE user_id = _uid AND from_user_id = _from AND type = 'group_invite';
  END IF;
END $$;

-- Everyone in the group, and those who were asked.
CREATE OR REPLACE FUNCTION public.chat_group_people(_group UUID)
RETURNS TABLE (id UUID, username TEXT, avatar_url TEXT, owner BOOLEAN, invited BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.username, p.avatar_url, p.id = g.created_by, x.invited
  FROM (SELECT m.user_id, false AS invited, m.joined_at AS at FROM public.chat_group_members m WHERE m.group_id = _group
        UNION ALL SELECT i.user_id, true, i.created_at FROM public.chat_group_invites i WHERE i.group_id = _group) x
  JOIN public.profiles p ON p.id = x.user_id JOIN public.chat_groups g ON g.id = _group
  WHERE public.in_chat_group(_group) AND public.second_factor_ok()
  ORDER BY x.invited, p.id <> g.created_by, x.at;
$$;

-- Leave a group, or as its owner remove someone or take back their invite.
CREATE OR REPLACE FUNCTION public.leave_chat_group(_group UUID, _person UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF _person IS NOT NULL AND _person <> _uid AND NOT EXISTS (SELECT 1 FROM public.chat_groups WHERE id = _group AND created_by = _uid) THEN
    RAISE EXCEPTION 'Only the group''s owner can remove people';
  END IF;
  DELETE FROM public.chat_group_members WHERE group_id = _group AND user_id = coalesce(_person, _uid);
  -- A declined invite stays, so that taking it back can't be used to ask again sooner.
  DELETE FROM public.chat_group_invites WHERE group_id = _group AND user_id = _person AND NOT declined;
END $$;

REVOKE ALL ON FUNCTION public.invite_to_chat_group(UUID, UUID[]), public.create_chat_group(TEXT, UUID[]), public.my_group_invites(),
  public.answer_group_invite(UUID, BOOLEAN), public.chat_group_people(UUID), public.leave_chat_group(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_to_chat_group(UUID, UUID[]), public.create_chat_group(TEXT, UUID[]), public.my_group_invites(),
  public.answer_group_invite(UUID, BOOLEAN), public.chat_group_people(UUID), public.leave_chat_group(UUID, UUID) TO authenticated;

-- Notices that ask someone to act come only from the database, so nobody can fake them.
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request', 'group_invite', 'call') OR (type = 'message' AND public.can_message_freely(user_id)));
