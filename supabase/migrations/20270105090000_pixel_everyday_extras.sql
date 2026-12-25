-- Everyday extras: coloured posts and who can comment, editing and pinning comments, muted and archived chats,
-- forwarded messages, photos, comments and reactions in groups and Pages, several photos and saved items in
-- Marketplace, and event covers and reminders.

-- ── Posts: coloured backgrounds and who can comment ────────────────────────
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS backdrop TEXT;
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS comments_from TEXT NOT NULL DEFAULT 'everyone';
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_backdrop_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_backdrop_check CHECK (backdrop IS NULL OR (backdrop ~ '^[a-z]{2,20}$' AND image_url IS NULL AND video_url IS NULL));
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_comments_from_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_comments_from_check CHECK (comments_from IN ('everyone', 'followers', 'friends', 'nobody'));

CREATE OR REPLACE FUNCTION public.can_comment(_post UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.can_view_post(_post) AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = _post AND (
    p.user_id = auth.uid() OR p.comments_from = 'everyone'
    OR (p.comments_from IN ('friends', 'followers') AND public.are_friends(auth.uid(), p.user_id))
    OR (p.comments_from = 'followers' AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = auth.uid() AND f.following_id = p.user_id))));
$$;
REVOKE ALL ON FUNCTION public.can_comment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_comment(UUID) TO anon, authenticated;
DROP POLICY IF EXISTS "Users can comment on visible posts" ON public.comments;
CREATE POLICY "Users can comment on visible posts" ON public.comments FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_comment(post_id));

-- ── Comments: edit your own, pin one on your post ──────────────────────────
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE public.reel_comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.reel_comments ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
-- Changes go through the functions below, so nobody pins their own comment on someone else's post.
REVOKE INSERT, UPDATE ON public.comments, public.reel_comments FROM anon, authenticated;
GRANT INSERT (id, user_id, post_id, parent_id, text) ON public.comments TO authenticated;
GRANT INSERT (id, user_id, reel_id, parent_id, text) ON public.reel_comments TO authenticated;

-- ── Groups and Pages: photos, comments and reactions ───────────────────────
ALTER TABLE public.community_group_posts ADD COLUMN IF NOT EXISTS photos TEXT[];
ALTER TABLE public.page_posts ADD COLUMN IF NOT EXISTS photos TEXT[];
ALTER TABLE public.community_group_posts DROP CONSTRAINT IF EXISTS community_group_posts_photos_check;
ALTER TABLE public.community_group_posts ADD CONSTRAINT community_group_posts_photos_check
  CHECK (photos IS NULL OR (coalesce(array_length(photos, 1), 0) BETWEEN 1 AND 10 AND array_position(photos, NULL) IS NULL));
ALTER TABLE public.page_posts DROP CONSTRAINT IF EXISTS page_posts_photos_check;
ALTER TABLE public.page_posts ADD CONSTRAINT page_posts_photos_check
  CHECK (photos IS NULL OR (coalesce(array_length(photos, 1), 0) BETWEEN 1 AND 10 AND array_position(photos, NULL) IS NULL));
-- A post needs words or a photo.
ALTER TABLE public.community_group_posts DROP CONSTRAINT IF EXISTS community_group_posts_body_check;
ALTER TABLE public.community_group_posts ADD CONSTRAINT community_group_posts_body_check
  CHECK (char_length(body) <= 5000 AND (char_length(body) > 0 OR photos IS NOT NULL));
ALTER TABLE public.page_posts DROP CONSTRAINT IF EXISTS page_posts_body_check;
ALTER TABLE public.page_posts ADD CONSTRAINT page_posts_body_check
  CHECK (char_length(body) <= 3000 AND (char_length(body) > 0 OR photos IS NOT NULL));

-- A comment or reaction belongs to one group post or one Page post.
CREATE TABLE IF NOT EXISTS public.community_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_post_id UUID REFERENCES public.community_group_posts(id) ON DELETE CASCADE,
  page_post_id UUID REFERENCES public.page_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at TIMESTAMPTZ,
  CHECK (num_nonnulls(group_post_id, page_post_id) = 1)
);
CREATE INDEX IF NOT EXISTS community_comments_group_post_idx ON public.community_comments (group_post_id, created_at);
CREATE INDEX IF NOT EXISTS community_comments_page_post_idx ON public.community_comments (page_post_id, created_at);
CREATE INDEX IF NOT EXISTS community_comments_user_idx ON public.community_comments (user_id);
CREATE TABLE IF NOT EXISTS public.community_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_post_id UUID REFERENCES public.community_group_posts(id) ON DELETE CASCADE,
  page_post_id UUID REFERENCES public.page_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(group_post_id, page_post_id) = 1),
  UNIQUE (group_post_id, user_id),
  UNIQUE (page_post_id, user_id)
);
CREATE INDEX IF NOT EXISTS community_reactions_user_idx ON public.community_reactions (user_id);

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS group_post_id UUID REFERENCES public.community_group_posts(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS page_post_id UUID REFERENCES public.page_posts(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS community_comment_id UUID REFERENCES public.community_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notifications_group_post_idx ON public.notifications (group_post_id) WHERE group_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_page_post_idx ON public.notifications (page_post_id) WHERE page_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_community_comment_idx ON public.notifications (community_comment_id) WHERE community_comment_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.community_post_author(_group_post UUID, _page_post UUID)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT p.user_id FROM public.community_group_posts p WHERE p.id = _group_post), (SELECT p.author_id FROM public.page_posts p WHERE p.id = _page_post));
$$;
CREATE OR REPLACE FUNCTION public.community_post_blocked(_group_post UUID, _page_post UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.users_block_each_other(auth.uid(), public.community_post_author(_group_post, _page_post));
$$;
/** Group owners and moderators, and a Page's owner and admins. */
CREATE OR REPLACE FUNCTION public.runs_community_post(_group_post UUID, _page_post UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.community_group_posts p WHERE p.id = _group_post AND public.is_community_group_admin(p.group_id))
    OR EXISTS (SELECT 1 FROM public.page_posts p WHERE p.id = _page_post AND public.is_page_admin(p.page_id));
$$;
/** Group posts are for the group's members, Page posts for everyone signed in. */
CREATE OR REPLACE FUNCTION public.can_view_community_post(_group_post UUID, _page_post UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.community_group_posts p WHERE p.id = _group_post AND public.is_community_group_member(p.group_id) AND public.shows_content_of(p.user_id)
      AND (NOT public.users_block_each_other(auth.uid(), p.user_id) OR public.is_community_group_admin(p.group_id)))
    OR EXISTS (SELECT 1 FROM public.page_posts p JOIN public.pages g ON g.id = p.page_id WHERE p.id = _page_post AND public.shows_content_of(g.owner_id)));
$$;
REVOKE ALL ON FUNCTION public.community_post_author(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.community_post_blocked(UUID, UUID), public.runs_community_post(UUID, UUID), public.can_view_community_post(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_post_blocked(UUID, UUID), public.runs_community_post(UUID, UUID), public.can_view_community_post(UUID, UUID) TO authenticated;

-- People who blocked each other don't see each other in groups either; whoever runs the group still can.
DROP POLICY IF EXISTS "Blocked people are hidden" ON public.community_group_posts;
CREATE POLICY "Blocked people are hidden" ON public.community_group_posts AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.users_block_each_other((SELECT auth.uid()), user_id) OR public.is_community_group_admin(group_id));

ALTER TABLE public.community_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_comments, public.community_reactions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.community_comments TO authenticated;
GRANT INSERT (id, group_post_id, page_post_id, user_id, text) ON public.community_comments TO authenticated;
GRANT SELECT ON public.community_reactions TO authenticated;
DROP POLICY IF EXISTS "Comments are visible with their post" ON public.community_comments;
CREATE POLICY "Comments are visible with their post" ON public.community_comments FOR SELECT TO authenticated
  USING (public.can_view_community_post(group_post_id, page_post_id) AND public.shows_content_of(user_id)
    AND (NOT public.users_block_each_other((SELECT auth.uid()), user_id) OR public.runs_community_post(group_post_id, page_post_id)));
DROP POLICY IF EXISTS "People comment as themselves" ON public.community_comments;
CREATE POLICY "People comment as themselves" ON public.community_comments FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.can_participate()) AND public.can_view_community_post(group_post_id, page_post_id)
    AND NOT public.community_post_blocked(group_post_id, page_post_id));
DROP POLICY IF EXISTS "Authors and whoever runs the place delete comments" ON public.community_comments;
CREATE POLICY "Authors and whoever runs the place delete comments" ON public.community_comments FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.runs_community_post(group_post_id, page_post_id));
DROP POLICY IF EXISTS "Reactions are visible with their post" ON public.community_reactions;
CREATE POLICY "Reactions are visible with their post" ON public.community_reactions FOR SELECT TO authenticated
  USING (public.can_view_community_post(group_post_id, page_post_id) AND public.shows_content_of(user_id));

CREATE OR REPLACE FUNCTION public.notify_community_comment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _author UUID := public.community_post_author(NEW.group_post_id, NEW.page_post_id);
BEGIN
  IF public.notification_suppressed(_author, NEW.user_id) THEN RETURN NEW; END IF;
  -- Someone who has left the group can't open the post any more.
  IF NEW.group_post_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.community_group_posts p JOIN public.community_group_members m ON m.group_id = p.group_id
    WHERE p.id = NEW.group_post_id AND m.user_id = _author AND m.status = 'active') THEN RETURN NEW; END IF;
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, group_post_id, page_post_id, community_comment_id)
  VALUES (_author, NEW.user_id, 'community_comment', public.notification_actor_name(NEW.user_id) || CASE WHEN NEW.group_post_id IS NOT NULL THEN ' commented on your group post' ELSE ' commented on your Page post' END,
    public.notification_snippet(NEW.text, 100), NEW.group_post_id, NEW.page_post_id, NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notify_community_comment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS notify_community_comment ON public.community_comments;
CREATE TRIGGER notify_community_comment AFTER INSERT ON public.community_comments FOR EACH ROW EXECUTE FUNCTION public.notify_community_comment();

CREATE OR REPLACE FUNCTION public.react_to_community_post(_type TEXT, _id UUID, _reaction TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _group UUID := CASE WHEN _type = 'group_post' THEN _id END;
  _page UUID := CASE WHEN _type = 'page_post' THEN _id END;
  _author UUID; _title TEXT;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF NOT public.can_view_community_post(_group, _page) OR public.community_post_blocked(_group, _page) THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  _author := public.community_post_author(_group, _page);
  IF _reaction IS NULL THEN
    DELETE FROM public.community_reactions r WHERE r.user_id = _uid AND _id IN (r.group_post_id, r.page_post_id);
    DELETE FROM public.notifications n WHERE n.type = 'community_reaction' AND n.from_user_id = _uid AND _id IN (n.group_post_id, n.page_post_id);
    RETURN;
  END IF;
  UPDATE public.community_reactions r SET reaction = _reaction WHERE r.user_id = _uid AND _id IN (r.group_post_id, r.page_post_id);
  IF NOT FOUND THEN
    INSERT INTO public.community_reactions (group_post_id, page_post_id, user_id, reaction) VALUES (_group, _page, _uid, _reaction) ON CONFLICT DO NOTHING;
  END IF;
  IF public.notification_suppressed(_author, _uid) THEN RETURN; END IF;
  IF _group IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.community_group_posts p JOIN public.community_group_members m ON m.group_id = p.group_id
    WHERE p.id = _group AND m.user_id = _author AND m.status = 'active') THEN RETURN; END IF;
  _title := public.notification_actor_name(_uid) || ' reacted ' || public.notification_reaction_emoji(_reaction) || CASE WHEN _group IS NOT NULL THEN ' to your group post' ELSE ' to your Page post' END;
  UPDATE public.notifications n SET title = _title WHERE n.type = 'community_reaction' AND n.from_user_id = _uid AND _id IN (n.group_post_id, n.page_post_id);
  IF NOT FOUND THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, group_post_id, page_post_id) VALUES (_author, _uid, 'community_reaction', _title, _group, _page);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.react_to_community_post(TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.react_to_community_post(TEXT, UUID, TEXT) TO authenticated;

-- However a group or Page post goes (a moderator, the whole group, a Page admin), its photos go too. A reported
-- post's files wait for the review, and child-safety files are held.
CREATE OR REPLACE FUNCTION public.keep_track_of_community_files()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _author UUID := coalesce(to_jsonb(OLD)->>'user_id', to_jsonb(OLD)->>'author_id')::uuid;
BEGIN
  -- Deleting your own: delete_my_content() and delete_my_account() already see to the files.
  IF OLD.photos IS NULL OR (_author = auth.uid() AND current_setting('pixel.files_handled', true) = '1') THEN RETURN NULL; END IF;
  INSERT INTO public.removed_files (bucket, path, hold, content_id)
    SELECT DISTINCT m[1], m[2], EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = OLD.id AND r.reason = 'child_safety'), OLD.id
    FROM unnest(OLD.photos) u, regexp_matches(u, '/m/(posts|reels|avatars)/(' || _author || '/[^?#|]+)') m
    ON CONFLICT (bucket, path) DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.keep_track_of_community_files() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS keep_track_of_files ON public.community_group_posts;
CREATE TRIGGER keep_track_of_files AFTER DELETE ON public.community_group_posts FOR EACH ROW EXECUTE FUNCTION public.keep_track_of_community_files();
DROP TRIGGER IF EXISTS keep_track_of_files ON public.page_posts;
CREATE TRIGGER keep_track_of_files AFTER DELETE ON public.page_posts FOR EACH ROW EXECUTE FUNCTION public.keep_track_of_community_files();

-- ── Editing and pinning ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.edit_comment(_type TEXT, _id UUID, _text TEXT)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _at TIMESTAMPTZ := now(); _done INT;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF char_length(btrim(coalesce(_text, ''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Write between 1 and 2000 characters'; END IF;
  IF _type = 'comment' THEN
    UPDATE public.comments SET text = btrim(_text), edited_at = _at WHERE id = _id AND user_id = _uid AND public.can_view_post(post_id);
  ELSIF _type = 'reel_comment' THEN
    UPDATE public.reel_comments SET text = btrim(_text), edited_at = _at WHERE id = _id AND user_id = _uid AND public.can_view_reel(reel_id);
  ELSIF _type = 'community_comment' THEN
    UPDATE public.community_comments SET text = btrim(_text), edited_at = _at WHERE id = _id AND user_id = _uid AND public.can_view_community_post(group_post_id, page_post_id);
  END IF;
  GET DIAGNOSTICS _done = ROW_COUNT;
  IF _type NOT IN ('comment', 'reel_comment', 'community_comment') OR _done = 0 THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  -- The notice about it quotes the comment.
  UPDATE public.notifications SET body = public.notification_snippet(btrim(_text), 100)
    WHERE from_user_id = _uid AND type IN ('comment', 'comment_reply', 'reel_comment', 'reel_comment_reply', 'community_comment') AND _id IN (comment_id, reel_comment_id, community_comment_id);
  RETURN _at;
END $$;
CREATE OR REPLACE FUNCTION public.pin_comment(_type TEXT, _id UUID, _pin BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _target UUID;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF _type = 'comment' THEN
    SELECT c.post_id INTO _target FROM public.comments c JOIN public.posts p ON p.id = c.post_id WHERE c.id = _id AND c.parent_id IS NULL AND p.user_id = _uid;
    IF _target IS NULL THEN RAISE EXCEPTION 'You can only pin comments on your own posts'; END IF;
    UPDATE public.comments SET pinned_at = CASE WHEN id = _id AND _pin THEN now() END WHERE post_id = _target AND (id = _id OR (_pin AND pinned_at IS NOT NULL));
  ELSIF _type = 'reel_comment' THEN
    SELECT c.reel_id INTO _target FROM public.reel_comments c JOIN public.reels r ON r.id = c.reel_id WHERE c.id = _id AND c.parent_id IS NULL AND r.user_id = _uid;
    IF _target IS NULL THEN RAISE EXCEPTION 'You can only pin comments on your own posts'; END IF;
    UPDATE public.reel_comments SET pinned_at = CASE WHEN id = _id AND _pin THEN now() END WHERE reel_id = _target AND (id = _id OR (_pin AND pinned_at IS NOT NULL));
  ELSE RAISE EXCEPTION 'This is no longer available';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.edit_comment(TEXT, UUID, TEXT), public.pin_comment(TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_comment(TEXT, UUID, TEXT), public.pin_comment(TEXT, UUID, BOOLEAN) TO authenticated;

-- ── Chats: mute, archive, forward ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_settings (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  other_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  muted BOOLEAN NOT NULL DEFAULT false,
  archived_at TIMESTAMPTZ, -- a newer message brings the chat back, unless it is muted
  PRIMARY KEY (user_id, other_id),
  CHECK (user_id <> other_id)
);
CREATE INDEX IF NOT EXISTS chat_settings_other_idx ON public.chat_settings (other_id);
ALTER TABLE public.chat_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_settings TO authenticated;
DROP POLICY IF EXISTS "Your chat choices are only for you" ON public.chat_settings;
CREATE POLICY "Your chat choices are only for you" ON public.chat_settings FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS forwarded BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS forwarded BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.skip_quiet_notification()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.contact_settings c WHERE c.user_id = NEW.user_id AND public.notification_kind(NEW.type) = ANY (c.quiet)) THEN RETURN NULL; END IF;
  IF NEW.type = 'message' AND EXISTS (SELECT 1 FROM public.chat_settings s WHERE s.user_id = NEW.user_id AND s.other_id = NEW.from_user_id AND s.muted) THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;

-- ── Marketplace: several photos and saved items ────────────────────────────
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS photos TEXT[];
ALTER TABLE public.marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_photos_check;
ALTER TABLE public.marketplace_listings ADD CONSTRAINT marketplace_listings_photos_check CHECK (photos IS NULL OR
  (coalesce(array_length(photos, 1), 0) BETWEEN 2 AND 10 AND array_position(photos, NULL) IS NULL AND photos[1] = image_url));
CREATE TABLE IF NOT EXISTS public.saved_listings (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.marketplace_listings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id)
);
CREATE INDEX IF NOT EXISTS saved_listings_listing_idx ON public.saved_listings (listing_id);
ALTER TABLE public.saved_listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saved_listings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.saved_listings TO authenticated;
DROP POLICY IF EXISTS "What you save is only for you" ON public.saved_listings;
CREATE POLICY "What you save is only for you" ON public.saved_listings FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

-- ── Events: cover photo and reminders ──────────────────────────────────────
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS image_url TEXT;
-- Which reminders went out. An event that moves by half a day or more is reminded about again.
CREATE TABLE IF NOT EXISTS public.event_reminders (
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('day', 'hour')),
  starts_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (event_id, kind)
);
ALTER TABLE public.event_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_reminders FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_event_reminders()
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH due AS (
    INSERT INTO public.event_reminders AS r (event_id, kind, starts_at)
    SELECT e.id, CASE WHEN e.starts_at > now() + INTERVAL '1 hour' THEN 'day' ELSE 'hour' END, e.starts_at FROM public.events e
    WHERE (e.starts_at > now() AND e.starts_at <= now() + INTERVAL '1 hour' OR e.starts_at > now() + INTERVAL '3 hours' AND e.starts_at <= now() + INTERVAL '24 hours')
      AND e.created_at < now() - INTERVAL '10 minutes' AND NOT public.is_suspended(e.host_id)
      AND NOT EXISTS (SELECT 1 FROM public.profiles h WHERE h.id = e.host_id AND h.is_deactivated)
    ON CONFLICT (event_id, kind) DO UPDATE SET starts_at = EXCLUDED.starts_at WHERE abs(extract(epoch FROM EXCLUDED.starts_at - r.starts_at)) >= 43200
    RETURNING r.event_id, r.kind
  )
  INSERT INTO public.notifications (user_id, type, title, body, event_id)
  SELECT s.user_id, 'event_reminder', CASE d.kind WHEN 'hour' THEN 'Your event starts within an hour' ELSE 'Your event is within a day' END, public.notification_snippet(e.title, 100), e.id
  FROM due d JOIN public.events e ON e.id = d.event_id JOIN public.event_rsvps s ON s.event_id = e.id AND s.status IN ('going', 'interested')
  WHERE s.user_id = e.host_id OR NOT public.users_block_each_other(s.user_id, e.host_id);
$$;
REVOKE ALL ON FUNCTION public.send_event_reminders() FROM PUBLIC, anon, authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('pixel-event-reminders', '*/10 * * * *', 'SELECT public.send_event_reminders()');
  END IF;
END $$;

-- Two-factor and suspensions cover the new tables too.
DO $$ DECLARE _table TEXT; BEGIN
  FOREACH _table IN ARRAY ARRAY['community_comments', 'community_reactions', 'chat_settings', 'saved_listings'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Two-factor code required" ON public.%I', _table);
    EXECUTE format('CREATE POLICY "Two-factor code required" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()))', _table);
  END LOOP;
END $$;

-- ── Shared lists: reports, deleting, exports, notices ──────────────────────
CREATE OR REPLACE FUNCTION public.notification_kind(_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN _type IN ('message', 'group_message') THEN 'messages'
    WHEN _type IN ('like', 'reel_like', 'comment_reaction', 'community_reaction') THEN 'reactions'
    WHEN _type IN ('comment', 'comment_reply', 'reel_comment', 'reel_comment_reply', 'community_comment') THEN 'comments'
    WHEN _type IN ('mention', 'tag') THEN 'mentions'
    WHEN _type IN ('follow', 'follow_accept') THEN 'followers'
    WHEN _type IN ('friend_request', 'friend_accept') THEN 'friends'
    WHEN _type IN ('story_reaction', 'story_reply') THEN 'stories'
    WHEN _type IN ('event_invite', 'event_reminder') THEN 'events'
    WHEN _type IN ('aura', 'crew') THEN 'aura'
  END;
$$;
-- Only the database writes these.
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request', 'group_invite', 'group_message', 'group_call', 'call', 'tag', 'comment_reaction', 'community_comment', 'community_reaction', 'event_reminder')
    OR (type = 'message' AND public.can_message_freely(user_id)));

CREATE OR REPLACE FUNCTION public.report_table(_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _type
    WHEN 'post' THEN 'posts' WHEN 'reel' THEN 'reels' WHEN 'story' THEN 'stories'
    WHEN 'comment' THEN 'comments' WHEN 'reel_comment' THEN 'reel_comments' WHEN 'community_comment' THEN 'community_comments'
    WHEN 'message' THEN 'messages' WHEN 'group_message' THEN 'group_messages'
    WHEN 'listing' THEN 'marketplace_listings' WHEN 'job' THEN 'job_listings' WHEN 'fundraiser' THEN 'fundraisers'
    WHEN 'event' THEN 'events' WHEN 'page' THEN 'pages' WHEN 'page_post' THEN 'page_posts'
    WHEN 'crew' THEN 'crews' WHEN 'group' THEN 'community_groups' WHEN 'group_post' THEN 'community_group_posts'
    WHEN 'live_stream' THEN 'live_streams' WHEN 'live_message' THEN 'live_stream_messages'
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
  _table TEXT := CASE WHEN _type IN ('post', 'reel', 'story', 'listing', 'message', 'group_message', 'group_post', 'page_post', 'event') THEN public.report_table(_type) END;
  _owner TEXT := CASE _type WHEN 'listing' THEN 'seller_id' WHEN 'message' THEN 'sender_id' WHEN 'group_message' THEN 'sender_id' WHEN 'page_post' THEN 'author_id' WHEN 'event' THEN 'host_id' ELSE 'user_id' END;
  _content TEXT;
  _urls TEXT[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _table IS NULL THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  PERFORM set_config('pixel.files_handled', '1', true);
  EXECUTE format('DELETE FROM public.%I t WHERE t.id = $1 AND t.%I = $2 RETURNING to_jsonb(t)::text', _table, _owner) INTO _content USING _id, _uid;
  IF _content IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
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
    ('community_comments', ARRAY['user_id'], true), ('community_reactions', ARRAY['user_id'], true),
    ('chat_settings', ARRAY['user_id', 'other_id'], false), ('saved_listings', ARRAY['user_id'], true),
    ('profiles', ARRAY['id'], true);
$function$;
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
  PERFORM set_config('pixel.files_handled', '1', true); -- the app removes this person's own files
  FOR _table IN SELECT * FROM public.personal_tables() LOOP
    EXECUTE format('DELETE FROM public.%I t WHERE %s', _table.name, public.owner_condition(_table.owner_columns)) USING _uid;
  END LOOP;
  -- Kept for a child, so deleting and starting again doesn't get round the age limit.
  DELETE FROM public.account_private WHERE user_id = _uid AND NOT public.is_underage(_uid);
  INSERT INTO public.deleted_accounts (user_id) VALUES (_uid) ON CONFLICT (user_id) DO UPDATE SET deleted_at = now();
END $$;
