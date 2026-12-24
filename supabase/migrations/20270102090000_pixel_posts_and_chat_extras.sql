-- Several photos per post, tagging people, reactions on comments, hiding posts, editing messages,
-- photos and voice notes in group chats, and choosing which notifications you get.

-- ── Several photos per post ────────────────────────────────────────────────
-- image_url stays the first photo, so older apps, grids and links keep working.
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS photos TEXT[];
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_photos_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_photos_check CHECK (photos IS NULL OR
  (coalesce(array_length(photos, 1), 0) BETWEEN 2 AND 10 AND array_position(photos, NULL) IS NULL AND photos[1] = image_url AND video_url IS NULL));

-- ── Tagging people ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.post_tags (
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  removed BOOLEAN NOT NULL DEFAULT false, -- the person took their own tag off, so they can't be tagged here again
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_tags_user_idx ON public.post_tags (user_id);
ALTER TABLE public.post_tags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.post_tags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.post_tags TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_see_tag(_post UUID, _user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_view_post(_post) AND public.shows_content_of(_user)
    AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = _post AND public.users_block_each_other(p.user_id, _user))
    AND (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), _user));
$$;
REVOKE ALL ON FUNCTION public.can_see_tag(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_see_tag(UUID, UUID) TO anon, authenticated;
DROP POLICY IF EXISTS "Tags are visible with their post" ON public.post_tags;
CREATE POLICY "Tags are visible with their post" ON public.post_tags FOR SELECT TO anon, authenticated USING (NOT removed AND public.can_see_tag(post_id, user_id));
DROP POLICY IF EXISTS "Two-factor code required" ON public.post_tags;
CREATE POLICY "Two-factor code required" ON public.post_tags AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Friends, and people who follow you. Nobody else can be tagged by you.
CREATE OR REPLACE FUNCTION public.people_i_can_tag()
RETURNS TABLE (id UUID, username TEXT, avatar_url TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, p.username, p.avatar_url FROM public.profiles p
  WHERE auth.uid() IS NOT NULL AND public.second_factor_ok() AND p.id <> auth.uid() AND public.shows_content_of(p.id)
    AND (EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = p.id AND f.following_id = auth.uid()) OR public.are_friends(p.id, auth.uid()))
    AND NOT public.users_block_each_other(auth.uid(), p.id)
  ORDER BY lower(p.username);
$$;

-- Makes _people the tags on your post. Anyone you can't tag, or who took their tag off, is skipped.
CREATE OR REPLACE FUNCTION public.tag_people(_post UUID, _people UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _p public.posts; _new UUID[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  SELECT * INTO _p FROM public.posts WHERE id = _post AND user_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You can only tag people in your own posts'; END IF;
  IF coalesce(cardinality(_people), 0) > 20 THEN RAISE EXCEPTION 'You can tag up to 20 people'; END IF;
  WITH gone AS (DELETE FROM public.post_tags t WHERE t.post_id = _post AND NOT t.removed AND NOT (t.user_id = ANY (coalesce(_people, '{}'))) RETURNING t.user_id)
    DELETE FROM public.notifications n USING gone WHERE n.post_id = _post AND n.type = 'tag' AND n.user_id = gone.user_id;
  WITH added AS (INSERT INTO public.post_tags (post_id, user_id) SELECT _post, t.id FROM public.people_i_can_tag() t WHERE t.id = ANY (_people)
    ON CONFLICT DO NOTHING RETURNING user_id) SELECT array_agg(user_id) INTO _new FROM added;
  -- Like mentions, nobody hears about a post they can't open yet.
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, post_id)
    SELECT person, _uid, 'tag', public.notification_actor_name(_uid) || ' tagged you in a post', public.notification_snippet(_p.caption, 80), _post
    FROM unnest(_new) person WHERE _p.created_at <= now() AND (_p.audience = 'public' OR (_p.audience = 'friends' AND public.are_friends(person, _uid)));
END $$;

CREATE OR REPLACE FUNCTION public.remove_my_tag(_post UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  UPDATE public.post_tags SET removed = true WHERE post_id = _post AND user_id = auth.uid();
  DELETE FROM public.notifications WHERE post_id = _post AND user_id = auth.uid() AND type = 'tag';
END $$;

-- ── Reactions on comments ──────────────────────────────────────────────────
-- They don't count towards Aura: aura_events() reads reactions to posts, reels and stories only.
CREATE TABLE IF NOT EXISTS public.comment_reactions (
  comment_id UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.reel_comment_reactions (
  comment_id UUID NOT NULL REFERENCES public.reel_comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS comment_reactions_user_idx ON public.comment_reactions (user_id);
CREATE INDEX IF NOT EXISTS reel_comment_reactions_user_idx ON public.reel_comment_reactions (user_id);
ALTER TABLE public.comment_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reel_comment_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comment_reactions, public.reel_comment_reactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.comment_reactions, public.reel_comment_reactions TO anon, authenticated;
-- The comments' own row rules apply inside these, so a reaction shows exactly when its comment does.
DROP POLICY IF EXISTS "Reactions are visible with their comment" ON public.comment_reactions;
CREATE POLICY "Reactions are visible with their comment" ON public.comment_reactions FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM public.comments c WHERE c.id = comment_id));
DROP POLICY IF EXISTS "Reactions are visible with their comment" ON public.reel_comment_reactions;
CREATE POLICY "Reactions are visible with their comment" ON public.reel_comment_reactions FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM public.reel_comments c WHERE c.id = comment_id));
DROP POLICY IF EXISTS "Two-factor code required" ON public.comment_reactions;
CREATE POLICY "Two-factor code required" ON public.comment_reactions AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));
DROP POLICY IF EXISTS "Two-factor code required" ON public.reel_comment_reactions;
CREATE POLICY "Two-factor code required" ON public.reel_comment_reactions AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Sets, changes or (with no reaction) removes your reaction to a comment, and keeps one notice for its author.
CREATE OR REPLACE FUNCTION public.react_to_comment(_type TEXT, _id UUID, _reaction TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _author UUID; _text TEXT; _post UUID; _reel UUID; _title TEXT;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF _type = 'comment' THEN
    SELECT c.user_id, c.text, c.post_id INTO _author, _text, _post FROM public.comments c WHERE c.id = _id AND public.can_view_post(c.post_id);
  ELSIF _type = 'reel_comment' THEN
    SELECT c.user_id, c.text, c.reel_id INTO _author, _text, _reel FROM public.reel_comments c WHERE c.id = _id AND public.can_view_reel(c.reel_id);
  END IF;
  IF _author IS NULL OR public.users_block_each_other(_uid, _author) OR NOT public.shows_content_of(_author) THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _reaction IS NULL THEN
    IF _type = 'comment' THEN DELETE FROM public.comment_reactions WHERE comment_id = _id AND user_id = _uid;
    ELSE DELETE FROM public.reel_comment_reactions WHERE comment_id = _id AND user_id = _uid; END IF;
    DELETE FROM public.notifications WHERE type = 'comment_reaction' AND from_user_id = _uid AND user_id = _author AND _id IN (comment_id, reel_comment_id);
    RETURN;
  END IF;
  IF _type = 'comment' THEN
    INSERT INTO public.comment_reactions AS r (comment_id, user_id, reaction) VALUES (_id, _uid, _reaction) ON CONFLICT (comment_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction;
  ELSE
    INSERT INTO public.reel_comment_reactions AS r (comment_id, user_id, reaction) VALUES (_id, _uid, _reaction) ON CONFLICT (comment_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction;
  END IF;
  IF public.notification_suppressed(_author, _uid) THEN RETURN; END IF;
  _title := public.notification_actor_name(_uid) || ' reacted ' || public.notification_reaction_emoji(_reaction) || ' to your comment';
  UPDATE public.notifications SET title = _title WHERE type = 'comment_reaction' AND from_user_id = _uid AND user_id = _author AND _id IN (comment_id, reel_comment_id);
  IF NOT FOUND THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, post_id, reel_id, comment_id, reel_comment_id)
    VALUES (_author, _uid, 'comment_reaction', _title, public.notification_snippet(_text, 80), _post, _reel,
      CASE WHEN _type = 'comment' THEN _id END, CASE WHEN _type = 'reel_comment' THEN _id END);
  END IF;
END $$;

-- ── Hiding posts ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hidden_posts (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS hidden_posts_post_idx ON public.hidden_posts (post_id);
ALTER TABLE public.hidden_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hidden_posts FROM PUBLIC, anon, authenticated;
-- Guests may ask too, and get nothing: feeds use one query for everyone.
GRANT SELECT ON public.hidden_posts TO anon;
GRANT SELECT, INSERT, DELETE ON public.hidden_posts TO authenticated;
DROP POLICY IF EXISTS "What you hide is only for you" ON public.hidden_posts;
CREATE POLICY "What you hide is only for you" ON public.hidden_posts FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Two-factor code required" ON public.hidden_posts;
CREATE POLICY "Two-factor code required" ON public.hidden_posts AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- ── Editing messages ───────────────────────────────────────────────────────
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

-- The same words as messagePreview() in the app.
CREATE OR REPLACE FUNCTION public.message_preview(_content TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE substring(_content FROM '^\[(gif|image|video|voice)\]')
    WHEN 'gif' THEN 'GIF' WHEN 'image' THEN 'Photo' WHEN 'video' THEN 'Video' WHEN 'voice' THEN 'Voice message' ELSE _content END;
$$;

-- Your own words, for 15 minutes. A notice that quotes them changes too, without another push.
CREATE OR REPLACE FUNCTION public.edit_message(_type TEXT, _id UUID, _text TEXT)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _old TEXT; _sent TIMESTAMPTZ; _to UUID; _now TIMESTAMPTZ := now();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF _type = 'message' THEN
    SELECT m.content, m.created_at, m.receiver_id INTO _old, _sent, _to FROM public.messages m
      WHERE m.id = _id AND m.sender_id = _uid AND NOT public.users_block_each_other(m.sender_id, m.receiver_id) FOR UPDATE;
  ELSIF _type = 'group_message' THEN
    SELECT m.content, m.created_at INTO _old, _sent FROM public.group_messages m
      WHERE m.id = _id AND m.sender_id = _uid AND public.in_chat_group(m.group_id) FOR UPDATE;
  END IF;
  IF _old IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _sent < _now - INTERVAL '15 minutes' THEN RAISE EXCEPTION 'You can only edit a message for 15 minutes'; END IF;
  IF _old ~ '^\[(gif|image|video|voice)\]' OR _text ~ '^\s*\[(gif|image|video|voice)\]' THEN RAISE EXCEPTION 'Only text can be edited'; END IF;
  IF length(btrim(coalesce(_text, ''))) = 0 THEN RAISE EXCEPTION 'Write something first'; END IF;
  IF length(_text) > (CASE WHEN _to IS NOT NULL AND NOT public.chat_is_open(_to, _uid) THEN 1000 ELSE 10000 END) THEN RAISE EXCEPTION 'That''s too long'; END IF;
  IF _type = 'message' THEN
    UPDATE public.messages SET content = _text, edited_at = _now WHERE id = _id;
    UPDATE public.notifications SET body = left(_text, 100) WHERE id = (SELECT n.id FROM public.notifications n
      WHERE n.user_id = _to AND n.from_user_id = _uid AND n.type = 'message' AND n.created_at BETWEEN _sent AND _sent + INTERVAL '1 minute' ORDER BY n.created_at LIMIT 1);
  ELSE
    UPDATE public.group_messages SET content = _text, edited_at = _now WHERE id = _id;
    UPDATE public.notifications n SET body = '@' || p.username || ': ' || left(_text, 100) FROM public.profiles p WHERE p.id = _uid AND n.group_message_id = _id AND n.type = 'group_message';
  END IF;
  RETURN _now;
END $$;

-- As before, and photos, GIFs and voice notes are named rather than shown as links.
CREATE OR REPLACE FUNCTION public.after_group_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _people UUID[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('group-notices' || NEW.group_id::text, 0));
  _people := ARRAY(SELECT m.user_id FROM public.chat_group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.group_id = NEW.group_id AND m.user_id <> NEW.sender_id AND NOT m.muted AND NOT p.is_deactivated
      AND NOT public.users_block_each_other(m.user_id, NEW.sender_id));
  DELETE FROM public.notifications n WHERE n.chat_group_id = NEW.group_id AND n.type = 'group_message' AND n.user_id = ANY(_people);
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, chat_group_id, group_message_id)
    SELECT person, NEW.sender_id, 'group_message', g.name, '@' || p.username || ': ' || left(public.message_preview(NEW.content), 100), NEW.group_id, NEW.id
    FROM unnest(_people) person, public.chat_groups g, public.profiles p WHERE g.id = NEW.group_id AND p.id = NEW.sender_id;
  RETURN NULL;
END $$;

-- ── Choosing your notifications ────────────────────────────────────────────
ALTER TABLE public.contact_settings ADD COLUMN IF NOT EXISTS quiet TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.contact_settings DROP CONSTRAINT IF EXISTS contact_settings_quiet_check;
ALTER TABLE public.contact_settings ADD CONSTRAINT contact_settings_quiet_check
  CHECK (quiet <@ ARRAY['messages', 'reactions', 'comments', 'mentions', 'followers', 'friends', 'stories', 'events', 'aura']);

-- The kind a notice belongs to. Nothing here means it can't be turned off: calls, message and
-- follow requests, group invites, sign-ins, plans, and anything from PIXEL's team.
CREATE OR REPLACE FUNCTION public.notification_kind(_type TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN _type IN ('message', 'group_message') THEN 'messages'
    WHEN _type IN ('like', 'reel_like', 'comment_reaction') THEN 'reactions'
    WHEN _type IN ('comment', 'comment_reply', 'reel_comment', 'reel_comment_reply') THEN 'comments'
    WHEN _type IN ('mention', 'tag') THEN 'mentions'
    WHEN _type IN ('follow', 'follow_accept') THEN 'followers'
    WHEN _type IN ('friend_request', 'friend_accept') THEN 'friends'
    WHEN _type IN ('story_reaction', 'story_reply') THEN 'stories'
    WHEN _type = 'event_invite' THEN 'events'
    WHEN _type IN ('aura', 'crew') THEN 'aura'
  END;
$$;
CREATE OR REPLACE FUNCTION public.skip_quiet_notification()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.contact_settings c WHERE c.user_id = NEW.user_id AND public.notification_kind(NEW.type) = ANY (c.quiet)) THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS skip_quiet_notification ON public.notifications;
CREATE TRIGGER skip_quiet_notification BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.skip_quiet_notification();

-- Tags and comment reactions are announced by the database only, so nobody can fake them.
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request', 'group_invite', 'group_message', 'call', 'tag', 'comment_reaction') OR (type = 'message' AND public.can_message_freely(user_id)));

-- ── Reports show every photo ───────────────────────────────────────────────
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
    WHEN 'post' THEN SELECT user_id, concat_ws(E'\n', caption, array_to_string(poll_options, ' / '), coalesce(video_url, array_to_string(photos, E'\n'), image_url)) INTO _owner, _copy FROM public.posts WHERE id = _id AND public.can_view_post(_id);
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


-- ── Export and account deletion ────────────────────────────────────────────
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
    ('profiles', ARRAY['id'], true);
$function$;

REVOKE ALL ON FUNCTION public.people_i_can_tag(), public.tag_people(UUID, UUID[]), public.remove_my_tag(UUID), public.react_to_comment(TEXT, UUID, TEXT),
  public.edit_message(TEXT, UUID, TEXT), public.skip_quiet_notification() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.people_i_can_tag(), public.tag_people(UUID, UUID[]), public.remove_my_tag(UUID), public.react_to_comment(TEXT, UUID, TEXT),
  public.edit_message(TEXT, UUID, TEXT) TO authenticated;
