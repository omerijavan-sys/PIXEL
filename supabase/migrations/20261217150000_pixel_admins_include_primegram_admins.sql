-- PIXEL admins are everyone in pixel.admin_users plus every Primegram X admin
-- (public.user_roles with role 'admin'), so one admin list covers both apps.
-- Signed-in users must be able to run the check: the app calls it to show the
-- Admin section, and admin-only row policies call it on their behalf.
-- PIXEL lives in the `pixel` schema of the shared Primegram X project, so both
-- schemas are named explicitly here.

CREATE OR REPLACE FUNCTION pixel.is_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM pixel.admin_users WHERE user_id = _user_id)
      OR EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = _user_id AND role = 'admin'::public.app_role
      )
$$;

REVOKE ALL ON FUNCTION pixel.is_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pixel.is_admin(uuid) TO authenticated;
