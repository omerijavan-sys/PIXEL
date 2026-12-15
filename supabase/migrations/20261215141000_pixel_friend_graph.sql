CREATE TABLE public.friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sender_id, receiver_id),
  CHECK (sender_id <> receiver_id)
);

CREATE INDEX friend_requests_inbox_idx
ON public.friend_requests (receiver_id, created_at DESC)
WHERE status = 'pending';
CREATE INDEX friend_requests_outbox_idx
ON public.friend_requests (sender_id, created_at DESC)
WHERE status = 'pending';

CREATE TABLE public.friendships (
  user_low_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_high_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_low_id, user_high_id),
  CHECK (user_low_id < user_high_id)
);

CREATE INDEX friendships_high_user_idx ON public.friendships (user_high_id, user_low_id);
ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.friend_requests, public.friendships FROM anon, authenticated;
GRANT SELECT ON public.friend_requests, public.friendships TO authenticated;

CREATE POLICY "Users can view friend requests involving them"
ON public.friend_requests FOR SELECT TO authenticated
USING (sender_id = auth.uid() OR receiver_id = auth.uid());

CREATE POLICY "Users can view their friendships"
ON public.friendships FOR SELECT TO authenticated
USING (auth.uid() IN (user_low_id, user_high_id));

CREATE OR REPLACE FUNCTION public.get_friend_status(p_other_user UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_other_user = v_user_id THEN
    RETURN 'self';
  END IF;
  IF public.users_block_each_other(v_user_id, p_other_user)
     OR NOT public.can_view_profile(p_other_user) THEN
    RETURN 'none';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.user_low_id = LEAST(v_user_id, p_other_user)
      AND f.user_high_id = GREATEST(v_user_id, p_other_user)
  ) THEN
    RETURN 'friends';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.friend_requests r
    WHERE r.sender_id = p_other_user AND r.receiver_id = v_user_id AND r.status = 'pending'
  ) THEN
    RETURN 'incoming';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.friend_requests r
    WHERE r.sender_id = v_user_id AND r.receiver_id = p_other_user AND r.status = 'pending'
  ) THEN
    RETURN 'outgoing';
  END IF;
  RETURN 'none';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_mutual_friend_count(p_other_user UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_other_user = v_user_id
     OR public.users_block_each_other(v_user_id, p_other_user)
     OR NOT public.can_view_profile(p_other_user) THEN
    RETURN 0;
  END IF;
  RETURN (
    SELECT count(*)::INTEGER
    FROM public.friendships mine
    JOIN public.friendships theirs
      ON CASE WHEN theirs.user_low_id = p_other_user THEN theirs.user_high_id ELSE theirs.user_low_id END
       = CASE WHEN mine.user_low_id = v_user_id THEN mine.user_high_id ELSE mine.user_low_id END
    WHERE v_user_id IN (mine.user_low_id, mine.user_high_id)
      AND p_other_user IN (theirs.user_low_id, theirs.user_high_id)
      AND CASE WHEN mine.user_low_id = v_user_id THEN mine.user_high_id ELSE mine.user_low_id END <> p_other_user
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.send_friend_request(p_target_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_status TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_target_id = v_user_id THEN
    RAISE EXCEPTION 'Cannot add yourself as a friend';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_target_id) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
  IF public.users_block_each_other(v_user_id, p_target_id) THEN
    RAISE EXCEPTION 'This account is unavailable';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext(LEAST(v_user_id::TEXT, p_target_id::TEXT)),
    hashtext(GREATEST(v_user_id::TEXT, p_target_id::TEXT))
  );

  IF EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.user_low_id = LEAST(v_user_id, p_target_id)
      AND f.user_high_id = GREATEST(v_user_id, p_target_id)
  ) THEN
    RETURN 'friends';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.friend_requests r
    WHERE r.sender_id = p_target_id AND r.receiver_id = v_user_id AND r.status = 'pending'
  ) THEN
    RETURN 'incoming';
  END IF;

  INSERT INTO public.friend_requests (sender_id, receiver_id, status, created_at, updated_at)
  VALUES (v_user_id, p_target_id, 'pending', now(), now())
  ON CONFLICT (sender_id, receiver_id) DO UPDATE
    SET status = 'pending', created_at = now(), updated_at = now();
  RETURN 'outgoing';
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_friend_request(p_sender_id UUID, p_accept BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM pg_advisory_xact_lock(
    hashtext(LEAST(v_user_id::TEXT, p_sender_id::TEXT)),
    hashtext(GREATEST(v_user_id::TEXT, p_sender_id::TEXT))
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.friend_requests r
    WHERE r.sender_id = p_sender_id AND r.receiver_id = v_user_id AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Pending friend request not found';
  END IF;
  IF public.users_block_each_other(p_sender_id, v_user_id) THEN
    RAISE EXCEPTION 'Cannot accept a request from a blocked account';
  END IF;

  UPDATE public.friend_requests
  SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
      updated_at = now()
  WHERE sender_id = p_sender_id AND receiver_id = v_user_id AND status = 'pending';

  IF p_accept THEN
    INSERT INTO public.friendships (user_low_id, user_high_id)
    VALUES (LEAST(p_sender_id, v_user_id), GREATEST(p_sender_id, v_user_id))
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_friend_request(p_target_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  DELETE FROM public.friend_requests
  WHERE sender_id = auth.uid() AND receiver_id = p_target_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending friend request not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_friend(p_target_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  DELETE FROM public.friendships
  WHERE user_low_id = LEAST(auth.uid(), p_target_id)
    AND user_high_id = GREATEST(auth.uid(), p_target_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Friendship not found';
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
  DELETE FROM public.friend_requests
  WHERE (sender_id = v_blocker_id AND receiver_id = p_target_id)
     OR (sender_id = p_target_id AND receiver_id = v_blocker_id);
  DELETE FROM public.friendships
  WHERE user_low_id = LEAST(v_blocker_id, p_target_id)
    AND user_high_id = GREATEST(v_blocker_id, p_target_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_friend_status(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_mutual_friend_count(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_friend_request(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_to_friend_request(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_friend_request(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_friend(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.block_user(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_friend_status(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_mutual_friend_count(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_friend_request(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_friend_request(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_friend_request(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_friend(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.block_user(UUID) TO authenticated;
