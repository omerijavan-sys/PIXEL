-- Reel likes and comments.
--
-- Reels used to write their likes and comments into public.likes and
-- public.comments with post_id = reel.id. Those tables reference
-- public.posts(id) and only accept rows for a post that passes
-- can_view_post, so a reel id could never be stored. Reels get their own
-- tables here, whose visibility follows the reel itself.

-- ---------------------------------------------------------------------------
-- 1. Who can see a reel (mirrors the reels SELECT policy)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_view_reel(_reel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT public.can_view_profile(r.user_id)
      AND (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), r.user_id))
    FROM public.reels r
    WHERE r.id = _reel_id
  ), false);
$$;

REVOKE ALL ON FUNCTION public.can_view_reel(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_reel(UUID) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reel likes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reel_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (reel_id, user_id)
);

CREATE INDEX IF NOT EXISTS reel_likes_user_id_idx ON public.reel_likes (user_id);

ALTER TABLE public.reel_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Reel likes are visible with their reel" ON public.reel_likes;
CREATE POLICY "Reel likes are visible with their reel"
ON public.reel_likes FOR SELECT TO anon, authenticated
USING (public.can_view_reel(reel_id));

DROP POLICY IF EXISTS "Users can like visible reels" ON public.reel_likes;
CREATE POLICY "Users can like visible reels"
ON public.reel_likes FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_view_reel(reel_id));

DROP POLICY IF EXISTS "Users can remove their reel likes" ON public.reel_likes;
CREATE POLICY "Users can remove their reel likes"
ON public.reel_likes FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. Reel comments (one level of replies, like post comments)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reel_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id UUID NOT NULL REFERENCES public.reels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.reel_comments(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reel_comments_reel_id_created_at_idx ON public.reel_comments (reel_id, created_at);
CREATE INDEX IF NOT EXISTS reel_comments_parent_id_idx ON public.reel_comments (parent_id);
CREATE INDEX IF NOT EXISTS reel_comments_user_id_idx ON public.reel_comments (user_id);

ALTER TABLE public.reel_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Reel comments are visible with their reel" ON public.reel_comments;
CREATE POLICY "Reel comments are visible with their reel"
ON public.reel_comments FOR SELECT TO anon, authenticated
USING (public.can_view_reel(reel_id));

DROP POLICY IF EXISTS "Users can comment on visible reels" ON public.reel_comments;
CREATE POLICY "Users can comment on visible reels"
ON public.reel_comments FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_view_reel(reel_id));

DROP POLICY IF EXISTS "Users can edit their reel comments" ON public.reel_comments;
CREATE POLICY "Users can edit their reel comments"
ON public.reel_comments FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_view_reel(reel_id));

DROP POLICY IF EXISTS "Users can delete their reel comments" ON public.reel_comments;
CREATE POLICY "Users can delete their reel comments"
ON public.reel_comments FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.validate_reel_comment_parent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent public.reel_comments%ROWTYPE;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_parent FROM public.reel_comments WHERE id = NEW.parent_id;
  IF NOT FOUND OR v_parent.reel_id <> NEW.reel_id THEN
    RAISE EXCEPTION 'Reply must belong to a comment on the same reel';
  END IF;

  -- Replies to a reply attach to the top-level comment.
  IF v_parent.parent_id IS NOT NULL THEN
    NEW.parent_id := v_parent.parent_id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_reel_comment_parent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS validate_reel_comment_parent ON public.reel_comments;
CREATE TRIGGER validate_reel_comment_parent
BEFORE INSERT OR UPDATE OF parent_id, reel_id ON public.reel_comments
FOR EACH ROW EXECUTE FUNCTION public.validate_reel_comment_parent();

DROP TRIGGER IF EXISTS update_reel_comments_updated_at ON public.reel_comments;
CREATE TRIGGER update_reel_comments_updated_at
BEFORE UPDATE ON public.reel_comments
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

GRANT SELECT ON public.reel_likes, public.reel_comments TO anon;
GRANT SELECT, INSERT, DELETE ON public.reel_likes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reel_comments TO authenticated;
