-- Facebook-parity pass: post reactions, comment replies, per-post audience,
-- and emoji reactions on direct messages.

-- ---------------------------------------------------------------------------
-- 1. Per-post audience
-- ---------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'public'
  CHECK (audience IN ('public', 'friends', 'only_me'));

CREATE OR REPLACE FUNCTION public.are_friends(_a UUID, _b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT _a IS NOT NULL AND _b IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.user_low_id = LEAST(_a, _b)
      AND f.user_high_id = GREATEST(_a, _b)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_post(_post_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN p.user_id = auth.uid() THEN true
      WHEN NOT public.can_view_profile(p.user_id) THEN false
      WHEN auth.uid() IS NOT NULL AND public.users_block_each_other(auth.uid(), p.user_id) THEN false
      WHEN p.audience = 'public' THEN true
      WHEN p.audience = 'friends' THEN public.are_friends(auth.uid(), p.user_id)
      ELSE false
    END
    FROM public.posts p
    WHERE p.id = _post_id
  ), false);
$$;

REVOKE ALL ON FUNCTION public.are_friends(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_post(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.are_friends(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_post(UUID) TO anon, authenticated;

DROP POLICY IF EXISTS "Posts are visible to permitted profile viewers" ON public.posts;
CREATE POLICY "Posts are visible to their audience"
ON public.posts FOR SELECT TO anon, authenticated
USING (public.can_view_post(id));

DROP POLICY IF EXISTS "Likes are visible with their post" ON public.likes;
CREATE POLICY "Likes are visible with their post"
ON public.likes FOR SELECT TO anon, authenticated
USING (public.can_view_post(post_id));

DROP POLICY IF EXISTS "Users can like visible posts" ON public.likes;
CREATE POLICY "Users can like visible posts"
ON public.likes FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND public.can_view_post(post_id));

DROP POLICY IF EXISTS "Comments are visible with their post" ON public.comments;
CREATE POLICY "Comments are visible with their post"
ON public.comments FOR SELECT TO anon, authenticated
USING (public.can_view_post(post_id));

DROP POLICY IF EXISTS "Users can comment on visible posts" ON public.comments;
CREATE POLICY "Users can comment on visible posts"
ON public.comments FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND public.can_view_post(post_id));

DROP POLICY IF EXISTS "Users can save visible posts" ON public.saved_posts;
CREATE POLICY "Users can save visible posts"
ON public.saved_posts FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_view_post(post_id));

-- Post media follows the post's audience, not only the owner's profile.
CREATE OR REPLACE FUNCTION public.can_view_media_object(_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_segment TEXT;
  v_owner_id UUID;
  v_story_id UUID;
  v_post_id UUID;
  v_suffix TEXT := '/posts/' || _object_name;
BEGIN
  v_owner_segment := (storage.foldername(_object_name))[1];
  IF v_owner_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_owner_id := v_owner_segment::UUID;
  END IF;

  SELECT s.id INTO v_story_id
  FROM public.stories s
  WHERE s.user_id = v_owner_id
    AND (
      right(s.image_url, length(v_suffix)) = v_suffix
      OR right(COALESCE(s.video_url, ''), length(v_suffix)) = v_suffix
    )
  LIMIT 1;

  IF v_story_id IS NOT NULL THEN
    RETURN public.can_view_story(v_story_id);
  END IF;

  SELECT p.id INTO v_post_id
  FROM public.posts p
  WHERE p.user_id = v_owner_id
    AND (
      right(COALESCE(p.image_url, ''), length(v_suffix)) = v_suffix
      OR right(COALESCE(p.video_url, ''), length(v_suffix)) = v_suffix
    )
  LIMIT 1;

  IF v_post_id IS NOT NULL THEN
    RETURN public.can_view_post(v_post_id);
  END IF;

  IF v_owner_id IS NOT NULL
     AND _object_name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/messages/'
     AND public.can_view_profile(v_owner_id) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.messages m
    WHERE auth.uid() IS NOT NULL
      AND (m.sender_id = auth.uid() OR m.receiver_id = auth.uid())
      AND position(_object_name IN m.content) > 0
      AND NOT public.users_block_each_other(m.sender_id, m.receiver_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_media_object(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_media_object(TEXT) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Post reactions (a like row now carries which reaction it is)
-- ---------------------------------------------------------------------------
ALTER TABLE public.likes
  ADD COLUMN IF NOT EXISTS reaction TEXT NOT NULL DEFAULT 'like'
  CHECK (reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry'));

DROP POLICY IF EXISTS "Users can change their own reaction" ON public.likes;
CREATE POLICY "Users can change their own reaction"
ON public.likes FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id AND public.can_view_post(post_id));

-- ---------------------------------------------------------------------------
-- 3. Comment replies (one level deep, like Facebook threads)
-- ---------------------------------------------------------------------------
ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES public.comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS comments_parent_id_idx ON public.comments (parent_id);

CREATE OR REPLACE FUNCTION public.validate_comment_parent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent public.comments%ROWTYPE;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_parent FROM public.comments WHERE id = NEW.parent_id;
  IF NOT FOUND OR v_parent.post_id <> NEW.post_id THEN
    RAISE EXCEPTION 'Reply must belong to a comment on the same post';
  END IF;

  -- Replies to a reply attach to the top-level comment.
  IF v_parent.parent_id IS NOT NULL THEN
    NEW.parent_id := v_parent.parent_id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_comment_parent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS validate_comment_parent ON public.comments;
CREATE TRIGGER validate_comment_parent
BEFORE INSERT OR UPDATE OF parent_id, post_id ON public.comments
FOR EACH ROW EXECUTE FUNCTION public.validate_comment_parent();

-- ---------------------------------------------------------------------------
-- 4. Emoji reactions on direct messages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.message_reactions (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (emoji IN ('❤️', '😂', '😮', '😢', '😡', '👍')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_access_message(_message_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.id = _message_id
      AND auth.uid() IS NOT NULL
      AND (m.sender_id = auth.uid() OR m.receiver_id = auth.uid())
      AND NOT public.users_block_each_other(m.sender_id, m.receiver_id)
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_message(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_message(UUID) TO authenticated;

CREATE POLICY "Chat participants can see reactions"
ON public.message_reactions FOR SELECT TO authenticated
USING (public.can_access_message(message_id));

CREATE POLICY "Chat participants can react"
ON public.message_reactions FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_access_message(message_id));

CREATE POLICY "Users can change their reaction"
ON public.message_reactions FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_access_message(message_id));

CREATE POLICY "Users can remove their reaction"
ON public.message_reactions FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

ALTER TABLE public.message_reactions REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
