ALTER TABLE public.profiles
  ADD COLUMN pixel_verified BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE public.community_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  privacy TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public', 'private')),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.community_group_members (
  group_id UUID NOT NULL REFERENCES public.community_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'moderator', 'member')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE public.community_group_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.community_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX community_groups_created_idx ON public.community_groups (created_at DESC);
CREATE INDEX community_group_posts_feed_idx ON public.community_group_posts (group_id, created_at DESC);
CREATE INDEX community_group_members_user_idx ON public.community_group_members (user_id, status);

ALTER TABLE public.community_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_group_posts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.community_groups, public.community_group_members, public.community_group_posts FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.community_groups TO authenticated;
GRANT SELECT ON public.community_group_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.community_group_posts TO authenticated;

CREATE OR REPLACE FUNCTION public.is_community_group_member(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_group_members m
    WHERE m.group_id = p_group_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_community_group_participant(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_group_members m
    WHERE m.group_id = p_group_id
      AND m.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_community_group_admin(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_group_members m
    WHERE m.group_id = p_group_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role IN ('owner', 'moderator')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_community_group_owner(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_group_members m
    WHERE m.group_id = p_group_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role = 'owner'
  );
$$;

CREATE OR REPLACE FUNCTION public.add_community_group_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.community_group_members (group_id, user_id, role, status)
  VALUES (NEW.id, NEW.created_by, 'owner', 'active');
  RETURN NEW;
END;
$$;

CREATE TRIGGER community_group_owner_on_create
AFTER INSERT ON public.community_groups
FOR EACH ROW EXECUTE FUNCTION public.add_community_group_owner();

CREATE TRIGGER community_groups_updated_at
BEFORE UPDATE ON public.community_groups
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE POLICY "Community groups are discoverable to signed-in users"
ON public.community_groups FOR SELECT TO authenticated
USING (privacy = 'public' OR public.is_community_group_participant(id));

CREATE POLICY "Users can create community groups"
ON public.community_groups FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid());

CREATE POLICY "Group owners can delete groups"
ON public.community_groups FOR DELETE TO authenticated
USING (public.is_community_group_owner(id));

CREATE POLICY "Members can view group membership and moderators can review requests"
ON public.community_group_members FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR public.is_community_group_admin(group_id)
);

CREATE POLICY "Group members can read group posts"
ON public.community_group_posts FOR SELECT TO authenticated
USING (public.is_community_group_member(group_id));

CREATE POLICY "Active group members can publish posts"
ON public.community_group_posts FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND public.is_community_group_member(group_id)
);

CREATE POLICY "Authors and group moderators can remove posts"
ON public.community_group_posts FOR DELETE TO authenticated
USING (
  user_id = auth.uid()
  OR public.is_community_group_admin(group_id)
);

CREATE OR REPLACE FUNCTION public.join_community_group(p_group_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_privacy TEXT;
  v_status TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT g.privacy INTO v_privacy
  FROM public.community_groups g
  WHERE g.id = p_group_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group not found';
  END IF;

  v_status := CASE WHEN v_privacy = 'public' THEN 'active' ELSE 'pending' END;
  INSERT INTO public.community_group_members (group_id, user_id, role, status)
  VALUES (p_group_id, v_user_id, 'member', v_status)
  ON CONFLICT (group_id, user_id) DO UPDATE
    SET status = CASE
      WHEN public.community_group_members.status = 'declined' THEN EXCLUDED.status
      ELSE public.community_group_members.status
    END;

  SELECT m.status INTO v_status
  FROM public.community_group_members m
  WHERE m.group_id = p_group_id AND m.user_id = v_user_id;
  RETURN v_status;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_community_group(p_group_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF public.is_community_group_owner(p_group_id) THEN
    RAISE EXCEPTION 'Group owner must delete the group or transfer ownership';
  END IF;
  DELETE FROM public.community_group_members
  WHERE group_id = p_group_id AND user_id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.review_community_group_member(
  p_group_id UUID,
  p_user_id UUID,
  p_accept BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_community_group_admin(p_group_id) THEN
    RAISE EXCEPTION 'Group moderator access required';
  END IF;
  UPDATE public.community_group_members
  SET status = CASE WHEN p_accept THEN 'active' ELSE 'declined' END
  WHERE group_id = p_group_id AND user_id = p_user_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending membership request not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_community_group_moderator(
  p_group_id UUID,
  p_user_id UUID,
  p_make_moderator BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_community_group_owner(p_group_id) THEN
    RAISE EXCEPTION 'Only the group owner can manage moderators';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'The group owner cannot change their own role';
  END IF;

  UPDATE public.community_group_members
  SET role = CASE WHEN p_make_moderator THEN 'moderator' ELSE 'member' END
  WHERE group_id = p_group_id
    AND user_id = p_user_id
    AND status = 'active'
    AND role <> 'owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active group member not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.is_community_group_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_community_group_participant(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_community_group_admin(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_community_group_owner(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_community_group_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.join_community_group(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_community_group(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_community_group_member(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_community_group_moderator(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_community_group_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_community_group_participant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_community_group_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_community_group_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_community_group(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_community_group(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_community_group_member(UUID, UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_community_group_moderator(UUID, UUID, BOOLEAN) TO authenticated;

CREATE TABLE public.pixel_verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('creator', 'public_figure', 'business')),
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 30 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  review_note TEXT NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX one_pending_pixel_verification_per_user
ON public.pixel_verification_requests (user_id)
WHERE status = 'pending';
CREATE INDEX pixel_verification_review_idx
ON public.pixel_verification_requests (status, created_at);

ALTER TABLE public.pixel_verification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pixel_verification_requests FROM anon, authenticated;
GRANT SELECT, INSERT ON public.pixel_verification_requests TO authenticated;

CREATE POLICY "Users and administrators can view verification requests"
ON public.pixel_verification_requests FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Users can request PIXEL verification"
ON public.pixel_verification_requests FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND status = 'pending'
  AND review_note = ''
  AND reviewed_at IS NULL
  AND reviewed_by IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.pixel_verified
  )
);

CREATE OR REPLACE FUNCTION public.guard_pixel_verified_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.pixel_verified IS DISTINCT FROM OLD.pixel_verified
     AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only PIXEL administrators can change verification status';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_pixel_verified_profile
BEFORE UPDATE OF pixel_verified ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_pixel_verified_profile();

CREATE OR REPLACE FUNCTION public.review_pixel_verification(
  p_request_id UUID,
  p_status TEXT,
  p_review_note TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;
  IF p_status NOT IN ('approved', 'denied') THEN
    RAISE EXCEPTION 'Invalid review status';
  END IF;
  IF char_length(COALESCE(p_review_note, '')) > 500 THEN
    RAISE EXCEPTION 'Review note is too long';
  END IF;

  UPDATE public.pixel_verification_requests
  SET status = p_status,
      review_note = COALESCE(p_review_note, ''),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = p_request_id AND status = 'pending'
  RETURNING user_id INTO v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending verification request not found';
  END IF;

  UPDATE public.profiles
  SET pixel_verified = (p_status = 'approved')
  WHERE id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_pixel_verified_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_pixel_verification(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_pixel_verification(UUID, TEXT, TEXT) TO authenticated;
