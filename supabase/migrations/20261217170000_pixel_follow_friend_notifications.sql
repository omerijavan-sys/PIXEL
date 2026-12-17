-- Notifications (and so push notifications) for follows, follow requests and
-- friend requests. Created by triggers, so the existing request functions
-- (request_to_follow, respond_to_follow_request, send_friend_request,
-- respond_to_friend_request) need no changes. Uses the helpers from
-- 20261217150000_pixel_like_comment_notifications.sql.

-- ── Follows ─────────────────────────────────────────────────────────────
-- A new follow normally tells the person followed. When the person followed
-- created the row themselves (approving a private-account request), it tells
-- the requester that they were accepted instead.
CREATE OR REPLACE FUNCTION public.notify_follow()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE type = 'follow' AND user_id = OLD.following_id AND from_user_id = OLD.follower_id;
    RETURN OLD;
  END IF;

  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.following_id THEN
    IF NOT public.notification_suppressed(NEW.follower_id, NEW.following_id) THEN
      DELETE FROM public.notifications
      WHERE type = 'follow_accept' AND user_id = NEW.follower_id AND from_user_id = NEW.following_id;
      INSERT INTO public.notifications (user_id, from_user_id, type, title)
      VALUES (NEW.follower_id, NEW.following_id, 'follow_accept',
              public.notification_actor_name(NEW.following_id) || ' accepted your follow request');
    END IF;
    RETURN NEW;
  END IF;

  IF public.notification_suppressed(NEW.following_id, NEW.follower_id) THEN RETURN NEW; END IF;
  -- Unfollowing and following again replaces the alert instead of stacking it.
  DELETE FROM public.notifications
  WHERE type = 'follow' AND user_id = NEW.following_id AND from_user_id = NEW.follower_id;
  INSERT INTO public.notifications (user_id, from_user_id, type, title)
  VALUES (NEW.following_id, NEW.follower_id, 'follow',
          public.notification_actor_name(NEW.follower_id) || ' started following you');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_follow ON public.follows;
CREATE TRIGGER notify_follow
  AFTER INSERT OR DELETE ON public.follows
  FOR EACH ROW EXECUTE FUNCTION public.notify_follow();

-- ── Follow requests (private accounts) ──────────────────────────────────
-- The request alert disappears once the request is gone: approved, declined
-- or cancelled.
CREATE OR REPLACE FUNCTION public.notify_follow_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE type = 'follow_request' AND user_id = OLD.target_id AND from_user_id = OLD.requester_id;
    RETURN OLD;
  END IF;

  IF public.notification_suppressed(NEW.target_id, NEW.requester_id) THEN RETURN NEW; END IF;
  DELETE FROM public.notifications
  WHERE type = 'follow_request' AND user_id = NEW.target_id AND from_user_id = NEW.requester_id;
  INSERT INTO public.notifications (user_id, from_user_id, type, title)
  VALUES (NEW.target_id, NEW.requester_id, 'follow_request',
          public.notification_actor_name(NEW.requester_id) || ' asked to follow you');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_follow_request ON public.follow_requests;
CREATE TRIGGER notify_follow_request
  AFTER INSERT OR DELETE ON public.follow_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_follow_request();

-- ── Friend requests ─────────────────────────────────────────────────────
-- Sending (or re-sending after a decline) tells the receiver. Accepting tells
-- the sender and clears the request alert; declining or deleting just clears it.
CREATE OR REPLACE FUNCTION public.notify_friend_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE type = 'friend_request' AND user_id = OLD.receiver_id AND from_user_id = OLD.sender_id;
    RETURN OLD;
  END IF;

  IF NEW.status = 'pending' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pending' OR OLD.created_at IS DISTINCT FROM NEW.created_at) THEN
    IF public.notification_suppressed(NEW.receiver_id, NEW.sender_id) THEN RETURN NEW; END IF;
    DELETE FROM public.notifications
    WHERE type = 'friend_request' AND user_id = NEW.receiver_id AND from_user_id = NEW.sender_id;
    INSERT INTO public.notifications (user_id, from_user_id, type, title)
    VALUES (NEW.receiver_id, NEW.sender_id, 'friend_request',
            public.notification_actor_name(NEW.sender_id) || ' sent you a friend request');
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status <> 'pending' THEN
    DELETE FROM public.notifications
    WHERE type = 'friend_request' AND user_id = NEW.receiver_id AND from_user_id = NEW.sender_id;
    IF NEW.status = 'accepted' AND NOT public.notification_suppressed(NEW.sender_id, NEW.receiver_id) THEN
      DELETE FROM public.notifications
      WHERE type = 'friend_accept' AND user_id = NEW.sender_id AND from_user_id = NEW.receiver_id;
      INSERT INTO public.notifications (user_id, from_user_id, type, title)
      VALUES (NEW.sender_id, NEW.receiver_id, 'friend_accept',
              public.notification_actor_name(NEW.receiver_id) || ' accepted your friend request');
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS notify_friend_request ON public.friend_requests;
CREATE TRIGGER notify_friend_request
  AFTER INSERT OR DELETE OR UPDATE OF status, created_at ON public.friend_requests
  FOR EACH ROW EXECUTE FUNCTION public.notify_friend_request();

REVOKE ALL ON FUNCTION public.notify_follow() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_follow_request() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_friend_request() FROM PUBLIC, anon, authenticated;
