-- Notifications (and so push notifications) for reactions and comments on posts
-- and reels. Created by triggers so they can't be forged or skipped by clients.

-- What each notification is about. Deleting the post, reel or comment removes
-- its notifications too.
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS post_id UUID REFERENCES public.posts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reel_id UUID REFERENCES public.reels(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS comment_id UUID REFERENCES public.comments(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reel_comment_id UUID REFERENCES public.reel_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notifications_post_idx ON public.notifications(post_id) WHERE post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_reel_idx ON public.notifications(reel_id) WHERE reel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_comment_idx ON public.notifications(comment_id) WHERE comment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_reel_comment_idx ON public.notifications(reel_comment_id) WHERE reel_comment_id IS NOT NULL;

-- ── Helpers ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notification_actor_name(_user UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT left(coalesce(
    (SELECT coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), '')) FROM public.profiles p WHERE p.id = _user),
    'Someone'), 60);
$$;

-- True when the actor shouldn't notify the recipient: themselves, or a block either way.
CREATE OR REPLACE FUNCTION public.notification_suppressed(_recipient UUID, _actor UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _recipient IS NULL OR _actor IS NULL OR _recipient = _actor OR EXISTS (
    SELECT 1 FROM public.blocked_users b
    WHERE (b.blocker_id = _recipient AND b.blocked_id = _actor)
       OR (b.blocker_id = _actor AND b.blocked_id = _recipient)
  );
$$;

CREATE OR REPLACE FUNCTION public.notification_reaction_emoji(_reaction TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _reaction
    WHEN 'love' THEN '❤️' WHEN 'haha' THEN '😂' WHEN 'wow' THEN '😮'
    WHEN 'sad' THEN '😢' WHEN 'angry' THEN '😡' ELSE '👍' END;
$$;

CREATE OR REPLACE FUNCTION public.notification_snippet(_text TEXT, _max INT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _text IS NULL OR btrim(_text) = '' THEN NULL
    WHEN char_length(regexp_replace(btrim(_text), '\s+', ' ', 'g')) > _max
      THEN left(regexp_replace(btrim(_text), '\s+', ' ', 'g'), _max - 1) || '…'
    ELSE regexp_replace(btrim(_text), '\s+', ' ', 'g') END;
$$;

-- ── Post reactions ──────────────────────────────────────────────────────
-- One notification per person per post: reacting again replaces it, changing
-- the reaction updates it (without a second push), and removing it deletes it.
CREATE OR REPLACE FUNCTION public.notify_post_reaction()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _owner UUID;
  _caption TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE type = 'like' AND post_id = OLD.post_id AND from_user_id = OLD.user_id;
    RETURN OLD;
  END IF;

  SELECT p.user_id, p.caption INTO _owner, _caption FROM public.posts p WHERE p.id = NEW.post_id;
  IF public.notification_suppressed(_owner, NEW.user_id) THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' THEN
    UPDATE public.notifications
    SET title = public.notification_actor_name(NEW.user_id) || ' reacted ' || public.notification_reaction_emoji(NEW.reaction) || ' to your post'
    WHERE type = 'like' AND post_id = NEW.post_id AND from_user_id = NEW.user_id;
    RETURN NEW;
  END IF;

  DELETE FROM public.notifications
  WHERE type = 'like' AND post_id = NEW.post_id AND from_user_id = NEW.user_id;
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, post_id)
  VALUES (
    _owner, NEW.user_id, 'like',
    public.notification_actor_name(NEW.user_id) || ' reacted ' || public.notification_reaction_emoji(NEW.reaction) || ' to your post',
    public.notification_snippet(_caption, 80), NEW.post_id
  );
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_post_reaction ON public.likes;
CREATE TRIGGER notify_post_reaction
  AFTER INSERT OR DELETE OR UPDATE OF reaction ON public.likes
  FOR EACH ROW EXECUTE FUNCTION public.notify_post_reaction();

-- ── Post comments and replies ───────────────────────────────────────────
-- A reply notifies the comment's author; the post's owner is notified of every
-- comment unless they already got the reply notification for it.
CREATE OR REPLACE FUNCTION public.notify_post_comment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _owner UUID;
  _parent_author UUID;
  _name TEXT := public.notification_actor_name(NEW.user_id);
BEGIN
  SELECT p.user_id INTO _owner FROM public.posts p WHERE p.id = NEW.post_id;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT c.user_id INTO _parent_author FROM public.comments c WHERE c.id = NEW.parent_id;
  END IF;

  IF NOT public.notification_suppressed(_parent_author, NEW.user_id) THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, post_id, comment_id)
    VALUES (_parent_author, NEW.user_id, 'comment_reply', _name || ' replied to your comment',
            public.notification_snippet(NEW.text, 100), NEW.post_id, NEW.id);
  END IF;

  IF _owner IS DISTINCT FROM _parent_author AND NOT public.notification_suppressed(_owner, NEW.user_id) THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, post_id, comment_id)
    VALUES (_owner, NEW.user_id, 'comment', _name || ' commented on your post',
            public.notification_snippet(NEW.text, 100), NEW.post_id, NEW.id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_post_comment ON public.comments;
CREATE TRIGGER notify_post_comment
  AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_post_comment();

-- ── Reel likes ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_reel_like()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _owner UUID;
  _caption TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE type = 'reel_like' AND reel_id = OLD.reel_id AND from_user_id = OLD.user_id;
    RETURN OLD;
  END IF;

  SELECT r.user_id, r.caption INTO _owner, _caption FROM public.reels r WHERE r.id = NEW.reel_id;
  IF public.notification_suppressed(_owner, NEW.user_id) THEN RETURN NEW; END IF;
  DELETE FROM public.notifications
  WHERE type = 'reel_like' AND reel_id = NEW.reel_id AND from_user_id = NEW.user_id;
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, reel_id)
  VALUES (_owner, NEW.user_id, 'reel_like', public.notification_actor_name(NEW.user_id) || ' liked your reel',
          public.notification_snippet(_caption, 80), NEW.reel_id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_reel_like ON public.reel_likes;
CREATE TRIGGER notify_reel_like
  AFTER INSERT OR DELETE ON public.reel_likes
  FOR EACH ROW EXECUTE FUNCTION public.notify_reel_like();

-- ── Reel comments and replies ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_reel_comment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _owner UUID;
  _parent_author UUID;
  _name TEXT := public.notification_actor_name(NEW.user_id);
BEGIN
  SELECT r.user_id INTO _owner FROM public.reels r WHERE r.id = NEW.reel_id;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT c.user_id INTO _parent_author FROM public.reel_comments c WHERE c.id = NEW.parent_id;
  END IF;

  IF NOT public.notification_suppressed(_parent_author, NEW.user_id) THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, reel_id, reel_comment_id)
    VALUES (_parent_author, NEW.user_id, 'reel_comment_reply', _name || ' replied to your comment',
            public.notification_snippet(NEW.text, 100), NEW.reel_id, NEW.id);
  END IF;

  IF _owner IS DISTINCT FROM _parent_author AND NOT public.notification_suppressed(_owner, NEW.user_id) THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body, reel_id, reel_comment_id)
    VALUES (_owner, NEW.user_id, 'reel_comment', _name || ' commented on your reel',
            public.notification_snippet(NEW.text, 100), NEW.reel_id, NEW.id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_reel_comment ON public.reel_comments;
CREATE TRIGGER notify_reel_comment
  AFTER INSERT ON public.reel_comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_reel_comment();

REVOKE ALL ON FUNCTION public.notify_post_reaction() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_post_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_reel_like() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_reel_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_actor_name(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_suppressed(UUID, UUID) FROM PUBLIC, anon, authenticated;
