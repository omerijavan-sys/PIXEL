-- Live replays: the host's phone films while they are live, and afterwards they choose whether to share it.
-- A long Live is stored as several files of up to 10 minutes, played one after the other.
-- The same people who could join (the host's followers) can watch it, with the chat as it happened.
CREATE TABLE IF NOT EXISTS public.live_replays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL UNIQUE REFERENCES public.live_streams(id) ON DELETE CASCADE,
  host_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  parts JSONB NOT NULL, -- [{"url": "...", "seconds": 600}]
  seconds INTEGER NOT NULL,
  started_at TIMESTAMPTZ NOT NULL, -- when the film starts, so the chat can keep up with it
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_replays_host_idx ON public.live_replays (host_id, created_at DESC);
CREATE INDEX IF NOT EXISTS live_replays_created_idx ON public.live_replays (created_at DESC);
ALTER TABLE public.live_replays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_replays FROM anon, authenticated;
GRANT SELECT ON public.live_replays TO authenticated; -- saved through save_live_replay(), deleted through delete_my_content()
DROP POLICY IF EXISTS "Hosts and followers can watch replays" ON public.live_replays;
CREATE POLICY "Hosts and followers can watch replays" ON public.live_replays FOR SELECT TO authenticated USING (
  host_id = (SELECT auth.uid())
  OR (EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = (SELECT auth.uid()) AND f.following_id = host_id)
    AND public.shows_content_of(host_id) AND NOT public.users_block_each_other((SELECT auth.uid()), host_id)));
DROP POLICY IF EXISTS "Two-factor code required" ON public.live_replays;
CREATE POLICY "Two-factor code required" ON public.live_replays AS RESTRICTIVE TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- The chat stays readable for as long as its replay is shared. Who wrote something, or the host, can take it out.
DROP POLICY IF EXISTS "Chat of a shared replay" ON public.live_stream_messages;
CREATE POLICY "Chat of a shared replay" ON public.live_stream_messages FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.live_replays r WHERE r.stream_id = live_stream_messages.stream_id)
  AND public.shows_content_of(user_id) AND NOT public.users_block_each_other((SELECT auth.uid()), user_id));
DROP POLICY IF EXISTS "Writers and hosts can remove live chat" ON public.live_stream_messages;
CREATE POLICY "Writers and hosts can remove live chat" ON public.live_stream_messages FOR DELETE TO authenticated USING (
  user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.live_replays r WHERE r.stream_id = live_stream_messages.stream_id AND r.host_id = (SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.save_live_replay(_stream UUID, _parts JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _live public.live_streams; _seconds INTEGER; _id UUID;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  SELECT * INTO _live FROM public.live_streams s WHERE s.id = _stream AND s.host_id = _uid AND s.status = 'ended' AND s.ended_at > now() - INTERVAL '1 day' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This Live can''t be saved any more'; END IF;
  IF jsonb_typeof(_parts) IS DISTINCT FROM 'array' OR jsonb_array_length(_parts) NOT BETWEEN 1 AND 12
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(_parts) p WHERE jsonb_typeof(p) <> 'object' OR jsonb_typeof(p->'seconds') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'url') IS DISTINCT FROM 'string') THEN
    RAISE EXCEPTION 'That recording can''t be used';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_parts) p WHERE (p->>'seconds')::numeric NOT BETWEEN 1 AND 900
    OR NOT starts_with(p->>'url', public.media_base() || '/m/posts/' || _uid || '/live/') OR p->>'url' !~ '/live/[0-9a-f-]{36}\.(mp4|webm)$') THEN
    RAISE EXCEPTION 'That recording can''t be used';
  END IF;
  SELECT round(sum((p->>'seconds')::numeric)) INTO _seconds FROM jsonb_array_elements(_parts) p;
  INSERT INTO public.live_replays (stream_id, host_id, title, parts, seconds, started_at)
    SELECT _stream, _uid, _live.title, jsonb_agg(jsonb_build_object('url', p->>'url', 'seconds', round((p->>'seconds')::numeric)) ORDER BY n), _seconds,
      greatest(_live.created_at, _live.ended_at - make_interval(secs => _seconds))
    FROM jsonb_array_elements(_parts) WITH ORDINALITY x(p, n)
    ON CONFLICT (stream_id) DO NOTHING RETURNING id INTO _id;
  IF _id IS NULL THEN RAISE EXCEPTION 'This Live is already saved'; END IF;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.save_live_replay(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_live_replay(UUID, JSONB) TO authenticated;

-- A replay that goes some other way than delete_my_content(), such as with its Live, takes its files along.
CREATE OR REPLACE FUNCTION public.after_live_replay_gone()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.host_id = auth.uid() AND current_setting('pixel.files_handled', true) = '1' THEN RETURN NULL; END IF;
  INSERT INTO public.removed_files (bucket, path, hold, content_id, due)
    SELECT DISTINCT 'posts', m[1], EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id IN (OLD.id, OLD.stream_id) AND r.reason = 'child_safety'), OLD.id, true
    FROM regexp_matches(OLD.parts::text, '/m/posts/(' || OLD.host_id || '/live/[A-Za-z0-9._-]+)', 'g') m
    ON CONFLICT (bucket, path) DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.after_live_replay_gone() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS after_live_replay_gone ON public.live_replays;
CREATE TRIGGER after_live_replay_gone AFTER DELETE ON public.live_replays FOR EACH ROW EXECUTE FUNCTION public.after_live_replay_gone();

-- ── Functions that learn about replays ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public.report_table(_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments' WHEN 'community_comment' THEN 'community_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages' WHEN 'page_post' THEN 'page_posts'
    WHEN 'crew' THEN 'crews' WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
    WHEN 'live_stream' THEN 'live_streams' WHEN 'live_replay' THEN 'live_replays' WHEN 'live_message' THEN 'live_stream_messages'
  END;
$$;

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
    WHEN 'community_comment' THEN SELECT user_id, text INTO _owner, _copy FROM public.community_comments WHERE id = _id AND public.can_view_community_post(group_post_id, page_post_id);
    WHEN 'message' THEN SELECT sender_id, content INTO _owner, _copy FROM public.messages WHERE id = _id AND receiver_id = _uid;
    WHEN 'group_message' THEN SELECT m.sender_id, m.content INTO _owner, _copy FROM public.group_messages m
      WHERE m.id = _id AND EXISTS (SELECT 1 FROM public.chat_group_members g WHERE g.group_id = m.group_id AND g.user_id = _uid);
    WHEN 'listing' THEN SELECT seller_id, concat_ws(E'\n', title, description, coalesce(array_to_string(photos, E'\n'), image_url)) INTO _owner, _copy FROM public.marketplace_listings WHERE id = _id;
    WHEN 'job' THEN SELECT poster_id, concat_ws(E'\n', title, company, description, apply_url) INTO _owner, _copy FROM public.job_listings WHERE id = _id;
    WHEN 'fundraiser' THEN SELECT organizer_id, concat_ws(E'\n', title, story, payment_info) INTO _owner, _copy FROM public.fundraisers WHERE id = _id;
    WHEN 'event' THEN SELECT host_id, concat_ws(E'\n', title, description, location, image_url) INTO _owner, _copy FROM public.events WHERE id = _id AND public.can_view_event(_id);
    WHEN 'page' THEN SELECT owner_id, concat_ws(E'\n', name, about, website) INTO _owner, _copy FROM public.pages WHERE id = _id;
    WHEN 'group' THEN SELECT created_by, concat_ws(E'\n', name, description) INTO _owner, _copy FROM public.community_groups WHERE id = _id;
    WHEN 'crew' THEN SELECT l.user_id, c.name INTO _owner, _copy FROM public.crews c JOIN public.crew_members l ON l.crew_id = c.id AND l.leader
      WHERE c.id = _id AND (EXISTS (SELECT 1 FROM public.crew_members m WHERE m.crew_id = _id AND m.user_id = _uid) OR EXISTS (SELECT 1 FROM public.crew_invites i WHERE i.crew_id = _id AND i.user_id = _uid));
    WHEN 'group_post' THEN SELECT p.user_id, concat_ws(E'\n', p.body, array_to_string(p.photos, E'\n')) INTO _owner, _copy FROM public.community_group_posts p
      WHERE p.id = _id AND EXISTS (SELECT 1 FROM public.community_group_members g WHERE g.group_id = p.group_id AND g.user_id = _uid AND g.status = 'active');
    WHEN 'page_post' THEN SELECT author_id, concat_ws(E'\n', body, array_to_string(photos, E'\n')) INTO _owner, _copy FROM public.page_posts WHERE id = _id AND public.can_view_community_post(NULL, _id);
    WHEN 'live_stream' THEN SELECT s.host_id, s.title INTO _owner, _copy FROM public.live_streams s
      WHERE s.id = _id AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = s.host_id);
    WHEN 'live_replay' THEN SELECT r.host_id, concat_ws(E'\n', r.title, (SELECT string_agg(p->>'url', E'\n') FROM jsonb_array_elements(r.parts) p)) INTO _owner, _copy FROM public.live_replays r
      WHERE r.id = _id AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _uid AND f.following_id = r.host_id);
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

CREATE OR REPLACE FUNCTION public.delete_my_content(_type text, _id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _table TEXT := CASE WHEN _type IN ('post', 'reel', 'story', 'listing', 'message', 'group_message', 'group_post', 'page_post', 'event', 'live_replay') THEN public.report_table(_type) END;
  _owner TEXT := CASE _type WHEN 'listing' THEN 'seller_id' WHEN 'message' THEN 'sender_id' WHEN 'group_message' THEN 'sender_id' WHEN 'page_post' THEN 'author_id' WHEN 'event' THEN 'host_id' WHEN 'live_replay' THEN 'host_id' ELSE 'user_id' END;
  _content TEXT;
  _urls TEXT[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _table IS NULL THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  PERFORM set_config('pixel.files_handled', '1', true);
  EXECUTE format('DELETE FROM public.%I t WHERE t.id = $1 AND t.%I = $2 RETURNING to_jsonb(t)::text', _table, _owner) INTO _content USING _id, _uid;
  IF _content IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _type IN ('message', 'group_message') AND _content::jsonb->>'content' ~ '^\[notice\]' THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  IF _type = 'message' THEN
    -- The notice about it quotes the message, so it goes too.
    DELETE FROM public.notifications WHERE id = (SELECT n.id FROM public.notifications n, jsonb_to_record(_content::jsonb) AS m(receiver_id UUID, created_at TIMESTAMPTZ)
      WHERE n.user_id = m.receiver_id AND n.from_user_id = _uid AND n.type = 'message' AND n.created_at BETWEEN m.created_at AND m.created_at + INTERVAL '1 minute' ORDER BY n.created_at LIMIT 1);
  END IF;
  _urls := ARRAY(SELECT DISTINCT m[1] FROM regexp_matches(_content, '(https?://[^"\s\\<>]+/' || _uid || '/[^"\s\\<>|]+)', 'g') m
    EXCEPT SELECT unnest(public.my_media_urls()));
  IF public.file_under_review(_id) THEN
    INSERT INTO public.removed_files (bucket, path, hold, content_id)
      SELECT DISTINCT m[1], m[2], EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = _id AND r.reason = 'child_safety'), _id
      FROM unnest(_urls) u, regexp_matches(u, '/m/(posts|reels|avatars)/(' || _uid || '/[^?#]+)') m
      ON CONFLICT (bucket, path) DO UPDATE SET hold = removed_files.hold OR EXCLUDED.hold, content_id = EXCLUDED.content_id, done_at = NULL;
    RETURN '{}';
  END IF;
  RETURN _urls;
END $function$;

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
    ('live_replays', ARRAY['host_id'], true), ('live_streams', ARRAY['host_id'], true), ('live_stream_messages', ARRAY['user_id'], true),
    ('live_stream_viewers', ARRAY['viewer_id'], true), ('live_stream_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('playlists', ARRAY['user_id'], true), ('wallets', ARRAY['user_id'], true), ('push_subscriptions', ARRAY['user_id'], false),
    ('pixel_verification_requests', ARRAY['user_id'], true), ('admin_users', ARRAY['user_id'], false),
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('birthdays', ARRAY['user_id'], true), ('sign_in_checks', ARRAY['user_id'], false),
    ('memberships', ARRAY['user_id'], true), ('blue_verified', ARRAY['user_id'], true), ('token_purchases', ARRAY['user_id'], true), ('membership_payments', ARRAY['user_id'], true),
    ('aura_members', ARRAY['user_id'], true), ('aura_entries', ARRAY['user_id'], true), ('aura_results', ARRAY['user_id'], true), ('aura_gifts', ARRAY['giver_id', 'receiver_id'], false),
    ('crew_members', ARRAY['user_id'], true), ('crew_invites', ARRAY['user_id', 'invited_by'], true),
    ('shop_owned', ARRAY['user_id'], true), ('shop_wearing', ARRAY['user_id'], true), ('token_gifts', ARRAY['user_id'], true),
    ('contact_settings', ARRAY['user_id'], true),
    ('message_choices', ARRAY['user_id', 'other_id'], false),
    ('chat_group_invites', ARRAY['user_id', 'invited_by'], false),
    ('post_tags', ARRAY['user_id'], true), ('hidden_posts', ARRAY['user_id'], true),
    ('comment_reactions', ARRAY['user_id'], true), ('reel_comment_reactions', ARRAY['user_id'], true),
    ('group_calls', ARRAY['started_by'], true), ('group_call_people', ARRAY['user_id'], true), ('group_call_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('community_comments', ARRAY['user_id'], true), ('community_reactions', ARRAY['user_id'], true),
    ('chat_settings', ARRAY['user_id', 'other_id'], false), ('saved_listings', ARRAY['user_id'], true),
    ('chat_poll_votes', ARRAY['user_id'], true), ('chat_timers', ARRAY['user_low_id', 'user_high_id'], false),
    ('profiles', ARRAY['id'], true);
$function$;

-- ── Every language ─────────────────────────────────────────────────────────
-- Notifications arrive in whichever language PIXEL has on that device (src/lib/languages.ts).
ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_language_check;
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_language_check CHECK (language ~ '^[a-z]{2,3}(-[A-Z]{2})?$');
