-- Notices for new group messages, unread counts, and muting a group.

ALTER TABLE public.chat_group_members ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.chat_group_members ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- Whether someone muted the group, and when they last read it, is only for them: my_chat_groups() shows your own.
REVOKE SELECT ON public.chat_group_members FROM authenticated;
GRANT SELECT (id, group_id, user_id, role, joined_at) ON public.chat_group_members TO authenticated;

-- A notice quotes the message, so it goes when the message is unsent or removed.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS chat_group_id UUID REFERENCES public.chat_groups(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS group_message_id UUID REFERENCES public.group_messages(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS notifications_chat_group_idx ON public.notifications (chat_group_id, user_id) WHERE chat_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_group_message_idx ON public.notifications (group_message_id) WHERE group_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS group_messages_group_idx ON public.group_messages (group_id, created_at DESC);

-- One notice per group: a new message takes the place of the last one, and still reaches people's phones.
CREATE OR REPLACE FUNCTION public.after_group_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _people UUID[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('group-notices' || NEW.group_id::text, 0));
  _people := ARRAY(SELECT m.user_id FROM public.chat_group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.group_id = NEW.group_id AND m.user_id <> NEW.sender_id AND NOT m.muted AND NOT p.is_deactivated
      AND NOT public.users_block_each_other(m.user_id, NEW.sender_id));
  DELETE FROM public.notifications n WHERE n.chat_group_id = NEW.group_id AND n.type = 'group_message' AND n.user_id = ANY(_people);
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, chat_group_id, group_message_id)
    SELECT person, NEW.sender_id, 'group_message', g.name, '@' || p.username || ': ' || left(NEW.content, 100), NEW.group_id, NEW.id
    FROM unnest(_people) person, public.chat_groups g, public.profiles p WHERE g.id = NEW.group_id AND p.id = NEW.sender_id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.after_group_message() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS after_group_message ON public.group_messages;
CREATE TRIGGER after_group_message AFTER INSERT ON public.group_messages FOR EACH ROW EXECUTE FUNCTION public.after_group_message();

-- As before, and the notices about the group go with whoever left.
CREATE OR REPLACE FUNCTION public.after_group_member_left()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _next UUID;
BEGIN
  DELETE FROM public.notifications WHERE chat_group_id = OLD.group_id AND user_id = OLD.user_id;
  PERFORM 1 FROM public.chat_groups WHERE id = OLD.group_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT m.user_id INTO _next FROM public.chat_group_members m WHERE m.group_id = OLD.group_id ORDER BY m.joined_at, m.id LIMIT 1;
  IF _next IS NULL THEN DELETE FROM public.chat_groups WHERE id = OLD.group_id;
  ELSE UPDATE public.chat_groups SET created_by = _next WHERE id = OLD.group_id AND created_by = OLD.user_id; END IF;
  RETURN NULL;
END $$;

-- Your groups, the most recently active first.
CREATE OR REPLACE FUNCTION public.my_chat_groups()
RETURNS TABLE (id UUID, name TEXT, muted BOOLEAN, unread BIGINT, last_message TEXT, last_from TEXT, last_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.id, g.name, m.muted,
    (SELECT count(*) FROM public.group_messages x WHERE x.group_id = g.id AND x.created_at > m.read_at AND x.sender_id <> m.user_id),
    left(l.content, 100), CASE WHEN l.sender_id = m.user_id THEN 'You' ELSE p.username END, l.created_at
  FROM public.chat_group_members m JOIN public.chat_groups g ON g.id = m.group_id
  LEFT JOIN LATERAL (SELECT x.content, x.sender_id, x.created_at FROM public.group_messages x WHERE x.group_id = g.id ORDER BY x.created_at DESC LIMIT 1) l ON true
  LEFT JOIN public.profiles p ON p.id = l.sender_id
  WHERE m.user_id = auth.uid() AND public.second_factor_ok()
  ORDER BY coalesce(l.created_at, m.joined_at) DESC;
$$;

CREATE OR REPLACE FUNCTION public.read_chat_group(_group UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  UPDATE public.chat_group_members SET read_at = now() WHERE group_id = _group AND user_id = auth.uid();
  DELETE FROM public.notifications WHERE chat_group_id = _group AND user_id = auth.uid() AND type = 'group_message';
END $$;

CREATE OR REPLACE FUNCTION public.mute_chat_group(_group UUID, _muted BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  UPDATE public.chat_group_members SET muted = _muted WHERE group_id = _group AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'You''re not in this group'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.my_chat_groups(), public.read_chat_group(UUID), public.mute_chat_group(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_groups(), public.read_chat_group(UUID), public.mute_chat_group(UUID, BOOLEAN) TO authenticated;

-- Group notices come only from the database too, so nobody can fake them.
DROP POLICY IF EXISTS "No message notices for requests" ON public.notifications;
CREATE POLICY "No message notices for requests" ON public.notifications AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (type NOT IN ('message', 'message_request', 'group_invite', 'group_message', 'call') OR (type = 'message' AND public.can_message_freely(user_id)));
