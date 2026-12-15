ALTER TABLE public.profiles
  ADD COLUMN profile_slug TEXT,
  ADD COLUMN professional_mode BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT profile_slug_format CHECK (
    profile_slug IS NULL OR profile_slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'
  ),
  ADD CONSTRAINT professional_mode_requires_public_profile CHECK (
    NOT professional_mode OR NOT is_private
  );

CREATE UNIQUE INDEX profiles_profile_slug_unique
ON public.profiles (profile_slug)
WHERE profile_slug IS NOT NULL;

CREATE TABLE public.profile_details (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_city TEXT NOT NULL DEFAULT '' CHECK (char_length(current_city) <= 100),
  hometown TEXT NOT NULL DEFAULT '' CHECK (char_length(hometown) <= 100),
  relationship_status TEXT NOT NULL DEFAULT 'prefer_not_to_say'
    CHECK (relationship_status IN (
      'single', 'in_relationship', 'engaged', 'married', 'partnered',
      'complicated', 'separated', 'widowed', 'prefer_not_to_say'
    )),
  visibility TEXT NOT NULL DEFAULT 'friends'
    CHECK (visibility IN ('public', 'friends', 'only_me')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.profile_experiences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  experience_type TEXT NOT NULL CHECK (experience_type IN ('work', 'education')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  organization TEXT NOT NULL CHECK (char_length(organization) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  start_date DATE,
  end_date DATE,
  visibility TEXT NOT NULL DEFAULT 'friends'
    CHECK (visibility IN ('public', 'friends', 'only_me')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX profile_experiences_user_idx
ON public.profile_experiences (user_id, experience_type, start_date DESC);

CREATE TRIGGER update_profile_details_updated_at
BEFORE UPDATE ON public.profile_details
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_experiences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_details, public.profile_experiences FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profile_details TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.profile_experiences TO authenticated;

CREATE OR REPLACE FUNCTION public.can_view_profile_field(p_owner_id UUID, p_visibility TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN auth.uid() = p_owner_id THEN true
    WHEN auth.uid() IS NULL OR public.users_block_each_other(auth.uid(), p_owner_id) THEN false
    WHEN NOT public.can_view_profile(p_owner_id) THEN false
    WHEN p_visibility = 'public' THEN true
    WHEN p_visibility = 'friends' THEN EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.user_low_id = LEAST(auth.uid(), p_owner_id)
        AND f.user_high_id = GREATEST(auth.uid(), p_owner_id)
    )
    ELSE false
  END;
$$;

CREATE POLICY "Users can view profile details by audience"
ON public.profile_details FOR SELECT TO authenticated
USING (public.can_view_profile_field(user_id, visibility));

CREATE POLICY "Users can create their own profile details"
ON public.profile_details FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own profile details"
ON public.profile_details FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can view profile experiences by audience"
ON public.profile_experiences FOR SELECT TO authenticated
USING (public.can_view_profile_field(user_id, visibility));

CREATE POLICY "Users can add their own profile experiences"
ON public.profile_experiences FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can remove their own profile experiences"
ON public.profile_experiences FOR DELETE TO authenticated
USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.set_professional_mode(p_enabled BOOLEAN)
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
  IF p_enabled AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_user_id AND p.is_private
  ) THEN
    RAISE EXCEPTION 'Switch your profile to public before enabling Professional Mode';
  END IF;

  UPDATE public.profiles
  SET professional_mode = p_enabled
  WHERE id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_profile_identity(
  p_profile_slug TEXT,
  p_full_name TEXT,
  p_bio TEXT,
  p_website TEXT,
  p_current_city TEXT,
  p_hometown TEXT,
  p_relationship_status TEXT,
  p_details_visibility TEXT,
  p_experience_type TEXT,
  p_experience_title TEXT,
  p_experience_organization TEXT,
  p_experience_start DATE,
  p_experience_end DATE,
  p_experience_visibility TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_experience_id UUID := NULL;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_details_visibility IS NULL
     OR p_details_visibility NOT IN ('public', 'friends', 'only_me')
     OR p_experience_visibility IS NULL
     OR p_experience_visibility NOT IN ('public', 'friends', 'only_me') THEN
    RAISE EXCEPTION 'Invalid profile audience';
  END IF;
  IF p_relationship_status IS NULL OR p_relationship_status NOT IN (
    'single', 'in_relationship', 'engaged', 'married', 'partnered',
    'complicated', 'separated', 'widowed', 'prefer_not_to_say'
  ) THEN
    RAISE EXCEPTION 'Invalid relationship status';
  END IF;
  IF (NULLIF(btrim(COALESCE(p_experience_title, '')), '') IS NULL)
     <> (NULLIF(btrim(COALESCE(p_experience_organization, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'Experience title and organization must both be provided';
  END IF;
  IF NULLIF(btrim(COALESCE(p_experience_title, '')), '') IS NOT NULL THEN
    IF p_experience_type IS NULL OR p_experience_type NOT IN ('work', 'education') THEN
      RAISE EXCEPTION 'Invalid experience type';
    END IF;
    IF p_experience_start IS NOT NULL AND p_experience_end IS NOT NULL
       AND p_experience_end < p_experience_start THEN
      RAISE EXCEPTION 'Experience end date must be after its start date';
    END IF;
  END IF;

  UPDATE public.profiles
  SET profile_slug = NULLIF(p_profile_slug, ''),
      full_name = p_full_name,
      bio = p_bio,
      website = p_website
  WHERE id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  INSERT INTO public.profile_details (
    user_id, current_city, hometown, relationship_status, visibility
  )
  VALUES (
    v_user_id, COALESCE(p_current_city, ''), COALESCE(p_hometown, ''),
    p_relationship_status, p_details_visibility
  )
  ON CONFLICT (user_id) DO UPDATE SET
    current_city = EXCLUDED.current_city,
    hometown = EXCLUDED.hometown,
    relationship_status = EXCLUDED.relationship_status,
    visibility = EXCLUDED.visibility;

  IF NULLIF(btrim(COALESCE(p_experience_title, '')), '') IS NOT NULL THEN
    INSERT INTO public.profile_experiences (
      user_id, experience_type, title, organization, start_date, end_date, visibility
    )
    VALUES (
      v_user_id, p_experience_type, btrim(p_experience_title), btrim(p_experience_organization),
      p_experience_start, p_experience_end, p_experience_visibility
    )
    RETURNING id INTO v_experience_id;
  END IF;
  RETURN v_experience_id;
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_profile_field(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_professional_mode(BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_profile_identity(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile_field(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_professional_mode(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_profile_identity(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT) TO authenticated;
