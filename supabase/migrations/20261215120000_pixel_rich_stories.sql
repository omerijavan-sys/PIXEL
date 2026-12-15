ALTER TABLE public.stories
  ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  ADD COLUMN video_url TEXT,
  ADD COLUMN audience TEXT NOT NULL DEFAULT 'followers'
    CHECK (audience IN ('public', 'followers', 'close_friends')),
  ADD COLUMN archived BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE public.close_friends (
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CHECK (owner_id <> friend_id)
);

CREATE TABLE public.story_views (
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE TABLE public.story_reactions (
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (emoji IN ('❤️', '😂', '😍', '😮', '👏', '🔥')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);

CREATE TABLE public.story_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX story_replies_story_created_idx ON public.story_replies (story_id, created_at);

CREATE TABLE public.story_highlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.story_highlight_items (
  highlight_id UUID NOT NULL REFERENCES public.story_highlights(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (highlight_id, story_id)
);

ALTER TABLE public.close_friends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_highlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_highlight_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.close_friends, public.story_views, public.story_reactions,
  public.story_replies, public.story_highlights, public.story_highlight_items FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.close_friends TO authenticated;
GRANT SELECT, INSERT ON public.story_views TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.story_reactions TO authenticated;
GRANT SELECT, INSERT ON public.story_replies TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.story_highlights TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.story_highlight_items TO authenticated;

CREATE OR REPLACE FUNCTION public.can_view_story(p_story_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN s.user_id = auth.uid() THEN true
      WHEN auth.uid() IS NULL THEN
        s.audience = 'public'
        AND NOT s.archived
        AND s.expires_at > now()
        AND public.can_view_profile(s.user_id)
      WHEN public.users_block_each_other(auth.uid(), s.user_id) THEN false
      WHEN s.archived OR s.expires_at <= now() THEN EXISTS (
        SELECT 1
        FROM public.story_highlight_items hi
        JOIN public.story_highlights h ON h.id = hi.highlight_id
        WHERE hi.story_id = s.id
          AND public.can_view_profile(s.user_id)
          AND (
            s.audience = 'public'
            OR (s.audience = 'followers' AND EXISTS (
              SELECT 1 FROM public.follows f
              WHERE f.follower_id = auth.uid() AND f.following_id = s.user_id
            ))
            OR (s.audience = 'close_friends' AND EXISTS (
              SELECT 1 FROM public.close_friends cf
              WHERE cf.owner_id = s.user_id AND cf.friend_id = auth.uid()
            ))
          )
      )
      WHEN NOT public.can_view_profile(s.user_id) THEN false
      WHEN s.audience = 'public' THEN true
      WHEN s.audience = 'followers' THEN EXISTS (
        SELECT 1 FROM public.follows f
        WHERE f.follower_id = auth.uid() AND f.following_id = s.user_id
      )
      WHEN s.audience = 'close_friends' THEN EXISTS (
        SELECT 1 FROM public.close_friends cf
        WHERE cf.owner_id = s.user_id AND cf.friend_id = auth.uid()
      )
      ELSE false
    END
    FROM public.stories s
    WHERE s.id = p_story_id
  ), false);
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
  v_story_id UUID;
BEGIN
  v_owner_segment := (storage.foldername(_object_name))[1];
  IF v_owner_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_owner_id := v_owner_segment::UUID;
  END IF;

  SELECT s.id INTO v_story_id
  FROM public.stories s
  WHERE s.user_id = v_owner_id
    AND (
      right(s.image_url, length('/posts/' || _object_name)) = '/posts/' || _object_name
      OR right(COALESCE(s.video_url, ''), length('/posts/' || _object_name)) = '/posts/' || _object_name
    )
  LIMIT 1;

  IF v_story_id IS NOT NULL THEN
    RETURN public.can_view_story(v_story_id);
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

CREATE OR REPLACE FUNCTION public.cleanup_expired_stories()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.stories
  SET archived = true
  WHERE expires_at <= now() AND NOT archived;
$$;

CREATE OR REPLACE FUNCTION public.handle_story_highlight_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_id UUID;
BEGIN
  SELECT owner_id INTO v_owner_id
  FROM public.story_highlights
  WHERE id = NEW.highlight_id;
  IF v_owner_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = NEW.story_id AND s.user_id = v_owner_id
  ) THEN
    RAISE EXCEPTION 'A highlight can only contain stories owned by its creator';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_story_highlight_item
BEFORE INSERT OR UPDATE ON public.story_highlight_items
FOR EACH ROW EXECUTE FUNCTION public.handle_story_highlight_item();

REVOKE ALL ON FUNCTION public.can_view_story(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_media_object(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_story_highlight_item() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_story(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_media_object(TEXT) TO anon, authenticated;

DROP POLICY IF EXISTS "Stories are visible to permitted profile viewers" ON public.stories;
DROP POLICY IF EXISTS "Users can create own stories" ON public.stories;
DROP POLICY IF EXISTS "Users can delete own stories" ON public.stories;
CREATE POLICY "Stories are visible to their audience"
ON public.stories FOR SELECT TO anon, authenticated
USING (public.can_view_story(id));

CREATE POLICY "Users can create their own stories"
ON public.stories FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND NOT archived
);

CREATE POLICY "Users can manage their own stories"
ON public.stories FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can remove their own stories"
ON public.stories FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Owners manage close friends"
ON public.close_friends FOR ALL TO authenticated
USING (owner_id = (SELECT auth.uid()))
WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE POLICY "Story owners can see viewers and viewers can see their own views"
ON public.story_views FOR SELECT TO authenticated
USING (
  viewer_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_views.story_id AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Users can record views of accessible stories"
ON public.story_views FOR INSERT TO authenticated
WITH CHECK (
  viewer_id = (SELECT auth.uid())
  AND public.can_view_story(story_id)
);

CREATE POLICY "Story participants can read reactions"
ON public.story_reactions FOR SELECT TO authenticated
USING (public.can_view_story(story_id));

CREATE POLICY "Viewers can react to accessible stories"
ON public.story_reactions FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND public.can_view_story(story_id)
  AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.user_id <> (SELECT auth.uid()))
);

CREATE POLICY "Users can update or remove their reactions"
ON public.story_reactions FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete their reactions"
ON public.story_reactions FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Story owners and reply senders can view replies"
ON public.story_replies FOR SELECT TO authenticated
USING (
  sender_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_replies.story_id AND s.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Viewers can reply to accessible stories"
ON public.story_replies FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND public.can_view_story(story_id)
  AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.user_id <> (SELECT auth.uid()))
);

CREATE POLICY "Highlight owners and eligible viewers can read highlights"
ON public.story_highlights FOR SELECT TO authenticated
USING (
  owner_id = (SELECT auth.uid())
  OR (
    public.can_view_profile(owner_id)
    AND NOT public.users_block_each_other((SELECT auth.uid()), owner_id)
  )
);

CREATE POLICY "Users manage their own highlights"
ON public.story_highlights FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE POLICY "Users update their own highlights"
ON public.story_highlights FOR UPDATE TO authenticated
USING (owner_id = (SELECT auth.uid()))
WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE POLICY "Users delete their own highlights"
ON public.story_highlights FOR DELETE TO authenticated
USING (owner_id = (SELECT auth.uid()));

CREATE POLICY "Highlight items are visible with their highlight"
ON public.story_highlight_items FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.story_highlights h
    WHERE h.id = story_highlight_items.highlight_id
      AND (
        h.owner_id = (SELECT auth.uid())
        OR (
          public.can_view_profile(h.owner_id)
          AND NOT public.users_block_each_other((SELECT auth.uid()), h.owner_id)
          AND public.can_view_story(story_highlight_items.story_id)
        )
      )
  )
);

CREATE POLICY "Owners add their stories to highlights"
ON public.story_highlight_items FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.story_highlights h
    WHERE h.id = story_highlight_items.highlight_id AND h.owner_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Owners reorder or remove highlight items"
ON public.story_highlight_items FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.story_highlights h
    WHERE h.id = story_highlight_items.highlight_id AND h.owner_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.story_highlights h
    WHERE h.id = story_highlight_items.highlight_id AND h.owner_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Owners remove highlight items"
ON public.story_highlight_items FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.story_highlights h
    WHERE h.id = story_highlight_items.highlight_id AND h.owner_id = (SELECT auth.uid())
  )
);

ALTER PUBLICATION supabase_realtime ADD TABLE public.story_replies;
ALTER PUBLICATION supabase_realtime ADD TABLE public.story_reactions;
