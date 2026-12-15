ALTER TABLE public.profiles
  ADD COLUMN profile_locked BOOLEAN NOT NULL DEFAULT false;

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
      WHEN auth.uid() IS NULL THEN NOT p.is_private AND NOT p.profile_locked
      WHEN public.users_block_each_other(auth.uid(), p.id) THEN false
      WHEN p.profile_locked THEN EXISTS (
        SELECT 1 FROM public.friendships f
        WHERE f.user_low_id = LEAST(auth.uid(), p.id)
          AND f.user_high_id = GREATEST(auth.uid(), p.id)
      )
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

REVOKE ALL ON FUNCTION public.can_view_profile(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO anon, authenticated;
