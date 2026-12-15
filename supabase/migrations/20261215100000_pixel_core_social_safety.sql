ALTER TABLE public.profiles
  ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN show_activity BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE public.saved_posts (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE public.blocked_users (
  blocker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id UUID REFERENCES public.posts(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'hate', 'nudity', 'violence', 'scam', 'other')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewing', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (reporter_id <> target_user_id)
);
CREATE INDEX content_reports_review_idx ON public.content_reports (status, created_at DESC);

CREATE TABLE public.follow_requests (
  requester_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (requester_id, target_id),
  CHECK (requester_id <> target_id)
);

ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.saved_posts, public.blocked_users, public.content_reports, public.follow_requests FROM anon, authenticated;

GRANT SELECT, INSERT, DELETE ON public.saved_posts TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.blocked_users TO authenticated;
GRANT INSERT, SELECT, UPDATE ON public.content_reports TO authenticated;
GRANT SELECT, DELETE ON public.follow_requests TO authenticated;

CREATE POLICY "Users can view their own blocks"
ON public.blocked_users FOR SELECT TO authenticated
USING (blocker_id = (SELECT auth.uid()));

CREATE POLICY "Users can create their own blocks"
ON public.blocked_users FOR INSERT TO authenticated
WITH CHECK (blocker_id = (SELECT auth.uid()));

CREATE POLICY "Users can remove their own blocks"
ON public.blocked_users FOR DELETE TO authenticated
USING (blocker_id = (SELECT auth.uid()));

CREATE POLICY "Users can submit content reports"
ON public.content_reports FOR INSERT TO authenticated
WITH CHECK (
  reporter_id = (SELECT auth.uid())
  AND reporter_id <> target_user_id
  AND (
    post_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = content_reports.post_id
        AND p.user_id = content_reports.target_user_id
    )
  )
);

CREATE POLICY "Admins can review content reports"
ON public.content_reports FOR SELECT TO authenticated
USING (public.is_admin((SELECT auth.uid())));

CREATE POLICY "Admins can update report review status"
ON public.content_reports FOR UPDATE TO authenticated
USING (public.is_admin((SELECT auth.uid())))
WITH CHECK (public.is_admin((SELECT auth.uid())));

CREATE POLICY "Users can view follow requests involving them"
ON public.follow_requests FOR SELECT TO authenticated
USING (requester_id = (SELECT auth.uid()) OR target_id = (SELECT auth.uid()));

CREATE POLICY "Requesters can cancel follow requests"
ON public.follow_requests FOR DELETE TO authenticated
USING (requester_id = (SELECT auth.uid()) OR target_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.users_block_each_other(_first UUID, _second UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.blocked_users b
    WHERE auth.uid() IN (_first, _second)
      AND ((b.blocker_id = _first AND b.blocked_id = _second)
       OR (b.blocker_id = _second AND b.blocked_id = _first))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(_profile_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN p.id = auth.uid() THEN true
      WHEN auth.uid() IS NULL THEN NOT p.is_private
      WHEN public.users_block_each_other(auth.uid(), p.id) THEN false
      WHEN NOT p.is_private THEN true
      ELSE EXISTS (
        SELECT 1
        FROM public.follows f
        WHERE f.follower_id = auth.uid()
          AND f.following_id = p.id
      )
    END
    FROM public.profiles p
    WHERE p.id = _profile_id
  ), false);
$$;

CREATE OR REPLACE FUNCTION public.request_to_follow(p_target_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_requester_id UUID := auth.uid();
  v_is_private BOOLEAN;
BEGIN
  IF v_requester_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_target_id = v_requester_id THEN
    RAISE EXCEPTION 'Cannot follow yourself';
  END IF;
  IF public.users_block_each_other(v_requester_id, p_target_id) THEN
    RAISE EXCEPTION 'This account is unavailable';
  END IF;
  SELECT p.is_private INTO v_is_private
  FROM public.profiles p WHERE p.id = p_target_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  IF v_is_private THEN
    INSERT INTO public.follow_requests (requester_id, target_id)
    VALUES (v_requester_id, p_target_id)
    ON CONFLICT (requester_id, target_id) DO NOTHING;
    RETURN 'requested';
  END IF;

  INSERT INTO public.follows (follower_id, following_id)
  VALUES (v_requester_id, p_target_id)
  ON CONFLICT (follower_id, following_id) DO NOTHING;
  RETURN 'following';
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_follow_request(p_requester_id UUID, p_accept BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.follow_requests r
    WHERE r.requester_id = p_requester_id AND r.target_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Follow request not found';
  END IF;

  DELETE FROM public.follow_requests
  WHERE requester_id = p_requester_id AND target_id = auth.uid();

  IF p_accept THEN
    IF public.users_block_each_other(p_requester_id, auth.uid()) THEN
      RAISE EXCEPTION 'Cannot approve a blocked account';
    END IF;
    INSERT INTO public.follows (follower_id, following_id)
    VALUES (p_requester_id, auth.uid())
    ON CONFLICT (follower_id, following_id) DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.block_user(p_target_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_blocker_id UUID := auth.uid();
BEGIN
  IF v_blocker_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_target_id = v_blocker_id THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;
  INSERT INTO public.blocked_users (blocker_id, blocked_id)
  VALUES (v_blocker_id, p_target_id)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;

  DELETE FROM public.follows
  WHERE (follower_id = v_blocker_id AND following_id = p_target_id)
     OR (follower_id = p_target_id AND following_id = v_blocker_id);
  DELETE FROM public.follow_requests
  WHERE (requester_id = v_blocker_id AND target_id = p_target_id)
     OR (requester_id = p_target_id AND target_id = v_blocker_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.unblock_user(p_target_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.blocked_users
  WHERE blocker_id = auth.uid() AND blocked_id = p_target_id;
$$;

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
BEGIN
  v_owner_segment := (storage.foldername(_object_name))[1];
  IF v_owner_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_owner_id := v_owner_segment::UUID;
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

REVOKE ALL ON FUNCTION public.users_block_each_other(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_profile(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_to_follow(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.respond_to_follow_request(UUID, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.block_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.unblock_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_media_object(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.users_block_each_other(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_to_follow(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_follow_request(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.block_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unblock_user(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_media_object(TEXT) TO anon, authenticated;

DROP POLICY IF EXISTS "Posts are viewable by everyone" ON public.posts;
CREATE POLICY "Posts are visible to permitted profile viewers"
ON public.posts FOR SELECT
USING (
  public.can_view_profile(user_id)
  AND (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), user_id))
);

DROP POLICY IF EXISTS "Users can create own follows" ON public.follows;
CREATE POLICY "Users can follow public profiles directly"
ON public.follows FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = follower_id
  AND NOT public.users_block_each_other(follower_id, following_id)
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = following_id AND NOT p.is_private
  )
);

DROP POLICY IF EXISTS "Likes are viewable by everyone" ON public.likes;
CREATE POLICY "Likes are visible with their post"
ON public.likes FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = likes.post_id AND public.can_view_profile(p.user_id)
  )
);

DROP POLICY IF EXISTS "Comments are viewable by everyone" ON public.comments;
CREATE POLICY "Comments are visible with their post"
ON public.comments FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = comments.post_id AND public.can_view_profile(p.user_id)
  )
);

DROP POLICY IF EXISTS "Users can create own likes" ON public.likes;
CREATE POLICY "Users can like visible posts"
ON public.likes FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = likes.post_id AND public.can_view_profile(p.user_id)
  )
);

DROP POLICY IF EXISTS "Users can create own comments" ON public.comments;
CREATE POLICY "Users can comment on visible posts"
ON public.comments FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = comments.post_id AND public.can_view_profile(p.user_id)
  )
);

DROP POLICY IF EXISTS "Stories are viewable by everyone" ON public.stories;
DROP POLICY IF EXISTS "Public can view active stories" ON public.stories;
DROP POLICY IF EXISTS "Owners can view own stories" ON public.stories;
CREATE POLICY "Stories are visible to permitted profile viewers"
ON public.stories FOR SELECT
USING (
  expires_at > now()
  AND public.can_view_profile(user_id)
  AND (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), user_id))
);

DROP POLICY IF EXISTS "Reels are viewable by everyone" ON public.reels;
CREATE POLICY "Reels are visible to permitted profile viewers"
ON public.reels FOR SELECT
USING (
  public.can_view_profile(user_id)
  AND (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), user_id))
);

UPDATE storage.buckets SET public = false WHERE id IN ('posts', 'reels');
DROP POLICY IF EXISTS "Post images are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Reel videos are publicly accessible" ON storage.objects;
CREATE POLICY "Users can read permitted social media"
ON storage.objects FOR SELECT TO anon, authenticated
USING (
  bucket_id IN ('posts', 'reels')
  AND public.can_view_media_object(name)
);

CREATE POLICY "Saved posts are visible to their saver"
ON public.saved_posts FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can save visible posts"
ON public.saved_posts FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = saved_posts.post_id AND public.can_view_profile(p.user_id)
  )
);

CREATE POLICY "Users can unsave their posts"
ON public.saved_posts FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

ALTER PUBLICATION supabase_realtime ADD TABLE public.follow_requests;

DROP POLICY IF EXISTS "Users can view their own messages" ON public.messages;
CREATE POLICY "Users can view messages unless blocked"
ON public.messages FOR SELECT TO authenticated
USING (
  (auth.uid() = sender_id OR auth.uid() = receiver_id)
  AND NOT public.users_block_each_other(sender_id, receiver_id)
);

DROP POLICY IF EXISTS "Users can send messages" ON public.messages;
CREATE POLICY "Users can send messages unless blocked"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = sender_id
  AND NOT public.users_block_each_other(sender_id, receiver_id)
);

DROP POLICY IF EXISTS "Users can view their own call sessions" ON public.call_sessions;
CREATE POLICY "Users can view calls unless blocked"
ON public.call_sessions FOR SELECT TO authenticated
USING (
  (auth.uid() = caller_id OR auth.uid() = receiver_id)
  AND NOT public.users_block_each_other(caller_id, receiver_id)
);

DROP POLICY IF EXISTS "Users can create call sessions" ON public.call_sessions;
CREATE POLICY "Users can create calls unless blocked"
ON public.call_sessions FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = caller_id
  AND NOT public.users_block_each_other(caller_id, receiver_id)
);
