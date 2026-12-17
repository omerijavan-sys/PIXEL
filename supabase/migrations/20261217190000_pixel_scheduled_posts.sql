-- Scheduled posts (Premium Pro and higher): a post whose created_at is in the
-- future stays hidden from everyone but its author until that time, then shows
-- up in feeds in its normal place. No background job is needed.

-- Only the author sees a post before its time. can_view_post also guards
-- comments, likes, polls, albums and the post's media files.
CREATE OR REPLACE FUNCTION public.can_view_post(_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
SELECT COALESCE((
SELECT CASE
WHEN p.user_id = auth.uid() THEN true
WHEN p.created_at > now() THEN false
WHEN NOT public.can_view_profile(p.user_id) THEN false
WHEN auth.uid() IS NOT NULL AND public.users_block_each_other(auth.uid(), p.user_id) THEN false
WHEN p.audience = 'public' THEN true
WHEN p.audience = 'friends' THEN public.are_friends(auth.uid(), p.user_id)
ELSE false
END
FROM public.posts p
WHERE p.id = _post_id
), false);
$function$;

-- Premium level (0 none, 1 Standard, 2 Pro, 3 Max, 4 Ultra). effective_level
-- comes from Primegram X; without it nobody can schedule.
CREATE OR REPLACE FUNCTION public.post_schedule_level(_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_level integer;
BEGIN
  IF to_regprocedure('public.effective_level(uuid)') IS NULL THEN
    RETURN 0;
  END IF;
  EXECUTE 'SELECT public.effective_level($1)' INTO v_level USING _user_id;
  RETURN COALESCE(v_level, 0);
END;
$function$;

-- Guard created_at: a time within two minutes of now (or in the past) means
-- "post now"; a later time needs Pro or higher and may be at most 30 days
-- ahead. A post that is already live cannot be moved; a scheduled one can be
-- rescheduled or published now.
CREATE OR REPLACE FUNCTION public.guard_post_schedule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_at IS NOT DISTINCT FROM OLD.created_at THEN
      RETURN NEW;
    END IF;
    IF OLD.created_at <= now() THEN
      NEW.created_at := OLD.created_at;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.created_at IS NULL OR NEW.created_at <= now() + interval '2 minutes' THEN
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  IF NEW.created_at > now() + interval '30 days 5 minutes' THEN
    RAISE EXCEPTION 'Posts can be scheduled up to 30 days ahead' USING ERRCODE = 'check_violation';
  END IF;
  IF public.post_schedule_level(NEW.user_id) < 2 THEN
    RAISE EXCEPTION 'Scheduling posts needs Premium Pro or higher' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_post_schedule ON public.posts;
CREATE TRIGGER guard_post_schedule
BEFORE INSERT OR UPDATE OF created_at ON public.posts
FOR EACH ROW EXECUTE FUNCTION public.guard_post_schedule();

REVOKE EXECUTE ON FUNCTION public.guard_post_schedule() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.post_schedule_level(uuid) FROM PUBLIC, anon, authenticated;
