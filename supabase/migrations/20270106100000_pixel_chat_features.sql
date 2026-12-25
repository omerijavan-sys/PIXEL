-- Chats: group photo, name and description, pinned messages, polls, documents and disappearing messages.
-- A message is still one text: "[file]link|size|name", "[poll]{q, options, many}", and "[notice]..." for
-- lines such as "changed the group photo", which only the functions here can write.

-- Where PIXEL's files are, so files that nobody needs any more can be taken offline.
CREATE OR REPLACE FUNCTION public.media_base()
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 'https://pixel-media.omerijavan.workers.dev' $$;

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS voted_at TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS voted_at TIMESTAMPTZ;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS messages_expires_idx ON public.messages (expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS group_messages_expires_idx ON public.group_messages (expires_at) WHERE expires_at IS NOT NULL;
ALTER TABLE public.chat_groups ADD COLUMN IF NOT EXISTS disappear_after INTEGER;

-- ── What can be sent ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.valid_chat_poll(_content TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _poll JSONB; _options JSONB;
BEGIN
  IF length(_content) > 4000 THEN RETURN false; END IF;
  _poll := substr(_content, 7)::jsonb;
  _options := _poll->'options';
  IF jsonb_typeof(_poll->'q') IS DISTINCT FROM 'string' OR jsonb_typeof(_poll->'many') IS DISTINCT FROM 'boolean' OR jsonb_typeof(_options) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  RETURN length(btrim(_poll->>'q')) BETWEEN 1 AND 200 AND jsonb_array_length(_options) BETWEEN 2 AND 10
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_options) o WHERE jsonb_typeof(o) <> 'string' OR length(btrim(o #>> '{}')) NOT BETWEEN 1 AND 100)
    AND (SELECT count(DISTINCT lower(btrim(o))) = count(*) FROM jsonb_array_elements_text(_options) o);
EXCEPTION WHEN invalid_text_representation OR untranslatable_character THEN RETURN false;
END $$;

-- How long new messages stay in a private chat. No row means for good. Either person can change it.
CREATE TABLE IF NOT EXISTS public.chat_timers (
  user_low_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_high_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seconds INTEGER NOT NULL,
  PRIMARY KEY (user_low_id, user_high_id),
  CHECK (user_low_id < user_high_id)
);
ALTER TABLE public.chat_timers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_timers FROM anon, authenticated; -- read through chat_state()

CREATE OR REPLACE FUNCTION public.check_chat_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _kind TEXT := substring(NEW.content FROM '^\[(notice|poll|file)\]'); _after INTEGER;
BEGIN
  NEW.pinned_at := NULL; NEW.voted_at := NULL; NEW.expires_at := NULL;
  IF _kind = 'notice' THEN
    IF current_setting('pixel.chat_notice', true) IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'This message can''t be sent'; END IF;
    RETURN NEW;
  ELSIF _kind = 'poll' THEN
    IF NOT public.valid_chat_poll(NEW.content) THEN RAISE EXCEPTION 'A poll needs a question and 2 to 10 different options'; END IF;
  ELSIF _kind = 'file' THEN
    IF NEW.content !~ '^\[file\]https://[^/|\s]+/m/posts/[0-9a-f-]{36}/messages/[0-9a-f-]{36}\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv|epub)\|[0-9]{1,9}\|[^|\r\n]{1,120}$' THEN
      RAISE EXCEPTION 'This kind of file can''t be sent';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'messages' THEN
    SELECT t.seconds INTO _after FROM public.chat_timers t WHERE t.user_low_id = least(NEW.sender_id, NEW.receiver_id) AND t.user_high_id = greatest(NEW.sender_id, NEW.receiver_id);
  ELSE
    SELECT g.disappear_after INTO _after FROM public.chat_groups g WHERE g.id = NEW.group_id;
  END IF;
  NEW.expires_at := now() + make_interval(secs => _after);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_chat_message ON public.messages;
CREATE TRIGGER check_chat_message BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.check_chat_message();
DROP TRIGGER IF EXISTS check_chat_message ON public.group_messages;
CREATE TRIGGER check_chat_message BEFORE INSERT ON public.group_messages FOR EACH ROW EXECUTE FUNCTION public.check_chat_message();

-- Out of sight the moment their time is up, even before they are deleted.
DROP POLICY IF EXISTS "Disappeared messages stay out of sight" ON public.messages;
CREATE POLICY "Disappeared messages stay out of sight" ON public.messages AS RESTRICTIVE FOR SELECT TO authenticated USING (expires_at IS NULL OR expires_at > now());
DROP POLICY IF EXISTS "Disappeared messages stay out of sight" ON public.group_messages;
CREATE POLICY "Disappeared messages stay out of sight" ON public.group_messages AS RESTRICTIVE FOR SELECT TO authenticated USING (expires_at IS NULL OR expires_at > now());

-- Writes a line such as "changed the group photo" into a chat. Only the functions below call it.
CREATE OR REPLACE FUNCTION public.write_chat_notice(_other UUID, _group UUID, _text TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM set_config('pixel.chat_notice', '1', true);
  IF _group IS NOT NULL THEN INSERT INTO public.group_messages (group_id, sender_id, content) VALUES (_group, auth.uid(), '[notice]' || _text);
  ELSE INSERT INTO public.messages (sender_id, receiver_id, content, read_at) VALUES (auth.uid(), _other, '[notice]' || _text, now()); END IF;
  PERFORM set_config('pixel.chat_notice', '', true);
END $$;

-- ── Group photo, name and description ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.update_chat_group(_group UUID, _name TEXT, _about TEXT, _photo TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _old public.chat_groups; _new_name TEXT := btrim(coalesce(_name, '')); _new_about TEXT := nullif(btrim(coalesce(_about, '')), '');
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  SELECT * INTO _old FROM public.chat_groups WHERE id = _group AND created_by = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the group''s owner can change this'; END IF;
  IF length(_new_name) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Give the group a name of up to 60 characters'; END IF;
  IF length(_new_about) > 300 THEN RAISE EXCEPTION 'Keep the description under 300 characters'; END IF;
  IF _photo IS NOT NULL AND _photo IS DISTINCT FROM _old.avatar_url
    AND NOT (starts_with(_photo, public.media_base() || '/m/posts/' || _uid || '/groups/') AND _photo ~ '/groups/[0-9a-f-]{36}\.(jpg|gif)$') THEN
    RAISE EXCEPTION 'That photo can''t be used';
  END IF;
  UPDATE public.chat_groups SET name = _new_name, description = _new_about, avatar_url = _photo, updated_at = now() WHERE id = _group;
  IF _new_name <> _old.name THEN PERFORM public.write_chat_notice(NULL, _group, 'name|' || _new_name); END IF;
  IF _photo IS DISTINCT FROM _old.avatar_url THEN PERFORM public.write_chat_notice(NULL, _group, CASE WHEN _photo IS NULL THEN 'nophoto' ELSE 'photo' END); END IF;
  IF _new_about IS DISTINCT FROM nullif(btrim(coalesce(_old.description, '')), '') THEN PERFORM public.write_chat_notice(NULL, _group, 'about'); END IF;
END $$;

-- ── Pinned messages ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pin_chat_message(_type TEXT, _id UUID, _pinned BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _group UUID; _one UUID; _two UUID; _at TIMESTAMPTZ := CASE WHEN _pinned THEN now() END;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  IF _type = 'group_message' THEN
    SELECT m.group_id INTO _group FROM public.group_messages m WHERE m.id = _id AND m.content !~ '^\[notice\]' AND public.in_chat_group(m.group_id) AND (m.expires_at IS NULL OR m.expires_at > now());
    IF _group IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
    PERFORM 1 FROM public.chat_groups WHERE id = _group AND created_by = _uid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Only the group''s owner can pin messages'; END IF;
    IF _pinned AND (SELECT count(*) FROM public.group_messages m WHERE m.group_id = _group AND m.id <> _id AND m.pinned_at IS NOT NULL) >= 3 THEN RAISE EXCEPTION 'You can pin up to 3 messages'; END IF;
    UPDATE public.group_messages SET pinned_at = _at WHERE id = _id;
  ELSE
    SELECT least(m.sender_id, m.receiver_id), greatest(m.sender_id, m.receiver_id) INTO _one, _two FROM public.messages m
      WHERE m.id = _id AND m.content !~ '^\[notice\]' AND public.can_access_message(m.id) AND (m.expires_at IS NULL OR m.expires_at > now());
    IF _one IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
    IF NOT public.chat_is_open(_one, _two) OR NOT public.chat_is_open(_two, _one) THEN RAISE EXCEPTION 'You can do this once you''ve accepted each other''s messages'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('chat-pins' || _one::text || _two::text, 0));
    IF _pinned AND (SELECT count(*) FROM public.messages m WHERE m.id <> _id AND m.pinned_at IS NOT NULL
        AND ((m.sender_id = _one AND m.receiver_id = _two) OR (m.sender_id = _two AND m.receiver_id = _one))) >= 3 THEN RAISE EXCEPTION 'You can pin up to 3 messages'; END IF;
    UPDATE public.messages SET pinned_at = _at WHERE id = _id;
  END IF;
END $$;

-- ── Polls ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chat_poll_votes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  group_message_id UUID REFERENCES public.group_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  choice SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(message_id, group_message_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_poll_votes_message_idx ON public.chat_poll_votes (message_id, user_id, choice) WHERE message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_poll_votes_group_idx ON public.chat_poll_votes (group_message_id, user_id, choice) WHERE group_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_poll_votes_user_idx ON public.chat_poll_votes (user_id);
ALTER TABLE public.chat_poll_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_poll_votes FROM anon, authenticated;
GRANT SELECT ON public.chat_poll_votes TO authenticated; -- voting goes through vote_in_chat_poll()
DROP POLICY IF EXISTS "People in the chat can see votes" ON public.chat_poll_votes;
CREATE POLICY "People in the chat can see votes" ON public.chat_poll_votes FOR SELECT TO authenticated USING (
  (message_id IS NOT NULL AND public.can_access_message(message_id))
  OR (group_message_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.group_messages m WHERE m.id = group_message_id)));
DROP POLICY IF EXISTS "Two-factor code required" ON public.chat_poll_votes;
CREATE POLICY "Two-factor code required" ON public.chat_poll_votes AS RESTRICTIVE TO authenticated USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- Replaces your votes; an empty list takes them back. The message changes too, which tells the other phones.
CREATE OR REPLACE FUNCTION public.vote_in_chat_poll(_type TEXT, _id UUID, _choices INTEGER[])
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _content TEXT; _poll JSONB; _now TIMESTAMPTZ := clock_timestamp(); _picked INTEGER[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  IF _type = 'group_message' THEN
    SELECT m.content INTO _content FROM public.group_messages m WHERE m.id = _id AND public.in_chat_group(m.group_id) AND (m.expires_at IS NULL OR m.expires_at > now()) FOR UPDATE;
  ELSE
    SELECT m.content INTO _content FROM public.messages m WHERE m.id = _id AND public.can_access_message(m.id) AND (m.expires_at IS NULL OR m.expires_at > now()) FOR UPDATE;
  END IF;
  IF _content IS NULL OR _content !~ '^\[poll\]' THEN RAISE EXCEPTION 'This poll is no longer available'; END IF;
  _poll := substr(_content, 7)::jsonb;
  _picked := ARRAY(SELECT DISTINCT c FROM unnest(coalesce(_choices, '{}')) c);
  IF EXISTS (SELECT 1 FROM unnest(_picked) c WHERE c IS NULL OR c < 0 OR c >= jsonb_array_length(_poll->'options')) OR (cardinality(_picked) > 1 AND NOT (_poll->>'many')::boolean) THEN
    RAISE EXCEPTION 'That vote can''t be counted';
  END IF;
  IF _type = 'group_message' THEN
    DELETE FROM public.chat_poll_votes WHERE group_message_id = _id AND user_id = _uid;
    INSERT INTO public.chat_poll_votes (group_message_id, user_id, choice) SELECT _id, _uid, c FROM unnest(_picked) c;
    UPDATE public.group_messages SET voted_at = _now WHERE id = _id;
  ELSE
    DELETE FROM public.chat_poll_votes WHERE message_id = _id AND user_id = _uid;
    INSERT INTO public.chat_poll_votes (message_id, user_id, choice) SELECT _id, _uid, c FROM unnest(_picked) c;
    UPDATE public.messages SET voted_at = _now WHERE id = _id;
  END IF;
  RETURN _now;
END $$;

-- ── Disappearing messages ──────────────────────────────────────────────────
-- For new messages only. 0 turns it off. Everyone in the chat sees a line saying who changed it.
CREATE OR REPLACE FUNCTION public.set_chat_timer(_other UUID, _group UUID, _seconds INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _old INTEGER;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'Your account can''t do this right now'; END IF;
  IF _seconds IS NULL OR _seconds NOT IN (0, 86400, 604800, 7776000) THEN RAISE EXCEPTION 'Choose one of the times shown'; END IF;
  IF _group IS NOT NULL THEN
    SELECT coalesce(g.disappear_after, 0) INTO _old FROM public.chat_groups g WHERE g.id = _group AND g.created_by = _uid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Only the group''s owner can change this'; END IF;
    IF _old = _seconds THEN RETURN; END IF;
    UPDATE public.chat_groups SET disappear_after = nullif(_seconds, 0) WHERE id = _group;
  ELSE
    IF _other IS NULL OR _other = _uid OR public.users_block_each_other(_uid, _other) OR NOT public.chat_is_open(_uid, _other) OR NOT public.chat_is_open(_other, _uid) THEN
      RAISE EXCEPTION 'You can do this once you''ve accepted each other''s messages';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('chat-timer' || least(_uid, _other)::text || greatest(_uid, _other)::text, 0));
    _old := coalesce((SELECT t.seconds FROM public.chat_timers t WHERE t.user_low_id = least(_uid, _other) AND t.user_high_id = greatest(_uid, _other)), 0);
    IF _old = _seconds THEN RETURN; END IF;
    IF _seconds = 0 THEN DELETE FROM public.chat_timers WHERE user_low_id = least(_uid, _other) AND user_high_id = greatest(_uid, _other);
    ELSE INSERT INTO public.chat_timers VALUES (least(_uid, _other), greatest(_uid, _other), _seconds) ON CONFLICT (user_low_id, user_high_id) DO UPDATE SET seconds = _seconds; END IF;
  END IF;
  PERFORM public.write_chat_notice(_other, _group, 'timer|' || _seconds);
END $$;

-- ── Files nobody needs any more ────────────────────────────────────────────
-- `due` files are removed by the pixel-media Worker, which asks file_expired() first.
ALTER TABLE public.removed_files ADD COLUMN IF NOT EXISTS due BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.removed_files ADD COLUMN IF NOT EXISTS request_id BIGINT;

CREATE OR REPLACE FUNCTION public.file_expired(_bucket TEXT, _path TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN f.hold THEN 'hold' ELSE 'delete' END FROM public.removed_files f
  WHERE f.bucket = _bucket AND f.path = _path AND f.due AND f.done_at IS NULL AND NOT public.file_under_review(f.content_id);
$$;

CREATE OR REPLACE FUNCTION public.after_group_photo_gone()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.avatar_url IS NOT DISTINCT FROM OLD.avatar_url THEN RETURN NULL; END IF;
  INSERT INTO public.removed_files (bucket, path, hold, due)
    SELECT 'posts', m[1], false, true FROM regexp_matches(OLD.avatar_url, '/m/posts/([0-9a-f-]{36}/groups/[A-Za-z0-9._-]+)$') m
    ON CONFLICT (bucket, path) DO NOTHING;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS after_group_photo_gone ON public.chat_groups;
CREATE TRIGGER after_group_photo_gone AFTER UPDATE OF avatar_url OR DELETE ON public.chat_groups FOR EACH ROW EXECUTE FUNCTION public.after_group_photo_gone();

-- Deletes messages whose time is up, with the notices quoting them and their files. Reported ones wait for the team.
CREATE OR REPLACE FUNCTION public.remove_expired_messages()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _row RECORD; _file RECORD; _path TEXT;
BEGIN
  FOR _row IN
    SELECT * FROM (
      (SELECT m.id, m.sender_id, m.receiver_id, m.content, m.created_at FROM public.messages m WHERE m.expires_at <= now() AND NOT public.file_under_review(m.id) ORDER BY m.expires_at LIMIT 2000)
      UNION ALL
      (SELECT m.id, m.sender_id, NULL, m.content, m.created_at FROM public.group_messages m WHERE m.expires_at <= now() AND NOT public.file_under_review(m.id) ORDER BY m.expires_at LIMIT 2000)) x
  LOOP
    IF _row.receiver_id IS NULL THEN DELETE FROM public.group_messages WHERE id = _row.id;
    ELSE
      DELETE FROM public.messages WHERE id = _row.id;
      DELETE FROM public.notifications WHERE id = (SELECT n.id FROM public.notifications n WHERE n.user_id = _row.receiver_id AND n.from_user_id = _row.sender_id AND n.type = 'message'
        AND n.created_at BETWEEN _row.created_at AND _row.created_at + INTERVAL '1 minute' ORDER BY n.created_at LIMIT 1);
    END IF;
    IF _row.content ~ '^\[(image|video|voice|file)\]' THEN
      _path := substring(_row.content FROM '/m/posts/([0-9a-f-]{36}/messages/[A-Za-z0-9._-]+)');
      -- A forwarded copy may still need the file.
      IF _path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.messages m WHERE position(_path IN m.content) > 0) AND NOT EXISTS (SELECT 1 FROM public.group_messages m WHERE position(_path IN m.content) > 0) THEN
        INSERT INTO public.removed_files (bucket, path, hold, content_id, due)
          VALUES ('posts', _path, EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = _row.id AND r.reason = 'child_safety'), _row.id, true)
          ON CONFLICT (bucket, path) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- Ask for each file until the Worker says it is gone.
  FOR _file IN SELECT * FROM public.removed_files f WHERE f.due AND f.done_at IS NULL AND NOT public.file_under_review(f.content_id) ORDER BY f.created_at LIMIT 100 LOOP
    IF EXISTS (SELECT 1 FROM net._http_response r WHERE r.id = _file.request_id AND r.status_code = 200) THEN
      UPDATE public.removed_files SET done_at = now() WHERE bucket = _file.bucket AND path = _file.path;
    ELSE
      UPDATE public.removed_files SET request_id = net.http_delete(url := public.media_base() || '/m/' || _file.bucket || '/' || _file.path) WHERE bucket = _file.bucket AND path = _file.path;
    END IF;
  END LOOP;
END $$;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('pixel-expired-messages', '*/10 * * * *', 'SELECT public.remove_expired_messages()');
  END IF;
END $$;

-- ── Functions that learn about the new kinds ───────────────────────────────

CREATE OR REPLACE FUNCTION public.message_preview(_content TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN _content ~ '^\[poll\]' THEN '📊 ' || coalesce(substr(_content, 7)::jsonb->>'q', '')
    WHEN _content ~ '^\[file\]' THEN '📎 ' || coalesce(substring(_content FROM '^[^|]*[|][0-9]+[|](.*)$'), '')
    ELSE CASE substring(_content FROM '^\[(gif|image|video|voice)\]')
    WHEN 'gif' THEN 'GIF' WHEN 'image' THEN 'Photo' WHEN 'video' THEN 'Video' WHEN 'voice' THEN 'Voice message' ELSE _content END END;
$$;

CREATE OR REPLACE FUNCTION public.check_message_request()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() OR public.users_block_each_other(NEW.sender_id, NEW.receiver_id)
    OR public.chat_is_open(NEW.receiver_id, NEW.sender_id) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.sender_id::text || NEW.receiver_id::text, 0));
  IF NEW.content ~ '^\s*\[(image|video|voice|gif|file|poll)\]' THEN RAISE EXCEPTION 'You can send photos, videos and voice messages once they accept your request'; END IF;
  IF length(NEW.content) > 1000 THEN RAISE EXCEPTION 'Keep it under 1,000 characters until they accept your request'; END IF;
  IF (SELECT count(*) FROM public.messages m WHERE m.sender_id = NEW.sender_id AND m.receiver_id = NEW.receiver_id) >= 3 THEN
    RAISE EXCEPTION 'You can send more once they accept your request';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.after_group_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _people UUID[];
BEGIN
  IF NEW.content ~ '^\[notice\]' THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('group-notices' || NEW.group_id::text, 0));
  _people := ARRAY(SELECT m.user_id FROM public.chat_group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.group_id = NEW.group_id AND m.user_id <> NEW.sender_id AND NOT m.muted AND NOT p.is_deactivated
      AND NOT public.users_block_each_other(m.user_id, NEW.sender_id));
  DELETE FROM public.notifications n WHERE n.chat_group_id = NEW.group_id AND n.type = 'group_message' AND n.user_id = ANY(_people);
  INSERT INTO public.notifications (user_id, from_user_id, type, title, body, chat_group_id, group_message_id)
    SELECT person, NEW.sender_id, 'group_message', g.name, '@' || p.username || ': ' || left(public.message_preview(NEW.content), 100), NEW.group_id, NEW.id
    FROM unnest(_people) person, public.chat_groups g, public.profiles p WHERE g.id = NEW.group_id AND p.id = NEW.sender_id;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.edit_message(_type TEXT, _id UUID, _text TEXT)
RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid(); _old TEXT; _sent TIMESTAMPTZ; _to UUID; _now TIMESTAMPTZ := now();
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NOT public.can_participate() THEN RAISE EXCEPTION 'You can''t do that right now'; END IF;
  IF _type = 'message' THEN
    SELECT m.content, m.created_at, m.receiver_id INTO _old, _sent, _to FROM public.messages m
      WHERE m.id = _id AND m.sender_id = _uid AND NOT public.users_block_each_other(m.sender_id, m.receiver_id) FOR UPDATE;
  ELSIF _type = 'group_message' THEN
    SELECT m.content, m.created_at INTO _old, _sent FROM public.group_messages m
      WHERE m.id = _id AND m.sender_id = _uid AND public.in_chat_group(m.group_id) FOR UPDATE;
  END IF;
  IF _old IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _sent < _now - INTERVAL '15 minutes' THEN RAISE EXCEPTION 'You can only edit a message for 15 minutes'; END IF;
  IF _old ~ '^\[(gif|image|video|voice|file|poll|notice)\]' OR _text ~ '^\s*\[(gif|image|video|voice|file|poll|notice)\]' THEN RAISE EXCEPTION 'Only text can be edited'; END IF;
  IF length(btrim(coalesce(_text, ''))) = 0 THEN RAISE EXCEPTION 'Write something first'; END IF;
  IF length(_text) > (CASE WHEN _to IS NOT NULL AND NOT public.chat_is_open(_to, _uid) THEN 1000 ELSE 10000 END) THEN RAISE EXCEPTION 'That''s too long'; END IF;
  IF _type = 'message' THEN
    UPDATE public.messages SET content = _text, edited_at = _now WHERE id = _id;
    UPDATE public.notifications SET body = left(_text, 100) WHERE id = (SELECT n.id FROM public.notifications n
      WHERE n.user_id = _to AND n.from_user_id = _uid AND n.type = 'message' AND n.created_at BETWEEN _sent AND _sent + INTERVAL '1 minute' ORDER BY n.created_at LIMIT 1);
  ELSE
    UPDATE public.group_messages SET content = _text, edited_at = _now WHERE id = _id;
    UPDATE public.notifications n SET body = '@' || p.username || ': ' || left(_text, 100) FROM public.profiles p WHERE p.id = _uid AND n.group_message_id = _id AND n.type = 'group_message';
  END IF;
  RETURN _now;
END $$;

CREATE OR REPLACE FUNCTION public.delete_my_content(_type text, _id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _table TEXT := CASE WHEN _type IN ('post', 'reel', 'story', 'listing', 'message', 'group_message', 'group_post', 'page_post', 'event') THEN public.report_table(_type) END;
  _owner TEXT := CASE _type WHEN 'listing' THEN 'seller_id' WHEN 'message' THEN 'sender_id' WHEN 'group_message' THEN 'sender_id' WHEN 'page_post' THEN 'author_id' WHEN 'event' THEN 'host_id' ELSE 'user_id' END;
  _content TEXT;
  _urls TEXT[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _table IS NULL THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  PERFORM set_config('pixel.files_handled', '1', true);
  EXECUTE format('DELETE FROM public.%I t WHERE t.id = $1 AND t.%I = $2 RETURNING to_jsonb(t)::text', _table, _owner) INTO _content USING _id, _uid;
  IF _content IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  IF _type IN ('message', 'group_message') AND _content::jsonb->>'content' ~ '^\[notice\]' THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  IF _type = 'message' THEN
    -- The notice about it quotes the message, so it goes too.
    DELETE FROM public.notifications WHERE id = (SELECT n.id FROM public.notifications n, jsonb_to_record(_content::jsonb) AS m(receiver_id UUID, created_at TIMESTAMPTZ)
      WHERE n.user_id = m.receiver_id AND n.from_user_id = _uid AND n.type = 'message' AND n.created_at BETWEEN m.created_at AND m.created_at + INTERVAL '1 minute' ORDER BY n.created_at LIMIT 1);
  END IF;
  _urls := ARRAY(SELECT DISTINCT m[1] FROM regexp_matches(_content, '(https?://[^"\s\\<>]+/' || _uid || '/[^"\s\\<>|]+)', 'g') m
    EXCEPT SELECT unnest(public.my_media_urls()));
  IF public.file_under_review(_id) THEN
    INSERT INTO public.removed_files (bucket, path, hold, content_id)
      SELECT DISTINCT m[1], m[2], EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = _id AND r.reason = 'child_safety'), _id
      FROM unnest(_urls) u, regexp_matches(u, '/m/(posts|reels|avatars)/(' || _uid || '/[^?#]+)') m
      ON CONFLICT (bucket, path) DO UPDATE SET hold = removed_files.hold OR EXCLUDED.hold, content_id = EXCLUDED.content_id, done_at = NULL;
    RETURN '{}';
  END IF;
  RETURN _urls;
END $function$;

CREATE OR REPLACE FUNCTION public.personal_tables()
 RETURNS TABLE(name text, owner_columns text[], exported boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  VALUES
    ('messages', ARRAY['sender_id', 'receiver_id'], true), ('message_reactions', ARRAY['user_id'], true),
    ('group_messages', ARRAY['sender_id'], true), ('chat_group_members', ARRAY['user_id'], true),
    ('call_sessions', ARRAY['caller_id', 'receiver_id'], true), ('notifications', ARRAY['user_id', 'from_user_id'], false),
    ('posts', ARRAY['user_id'], true), ('comments', ARRAY['user_id'], true), ('likes', ARRAY['user_id'], true),
    ('poll_votes', ARRAY['user_id'], true), ('saved_posts', ARRAY['user_id'], true), ('albums', ARRAY['owner_id'], true),
    ('reels', ARRAY['user_id'], true), ('reel_comments', ARRAY['user_id'], true), ('reel_likes', ARRAY['user_id'], true),
    ('reel_views', ARRAY['viewer_id'], true), ('stories', ARRAY['user_id'], true), ('story_highlights', ARRAY['owner_id'], true),
    ('story_reactions', ARRAY['user_id'], true), ('story_replies', ARRAY['sender_id'], true), ('story_views', ARRAY['viewer_id'], true),
    ('follows', ARRAY['follower_id', 'following_id'], true), ('follow_requests', ARRAY['requester_id', 'target_id'], true),
    ('friend_requests', ARRAY['sender_id', 'receiver_id'], true), ('friendships', ARRAY['user_low_id', 'user_high_id'], true),
    ('close_friends', ARRAY['owner_id', 'friend_id'], false), ('blocked_users', ARRAY['blocker_id'], true),
    ('community_groups', ARRAY['created_by'], true), ('community_group_members', ARRAY['user_id'], true),
    ('community_group_posts', ARRAY['user_id'], true), ('events', ARRAY['host_id'], true), ('event_rsvps', ARRAY['user_id'], true),
    ('pages', ARRAY['owner_id'], true), ('page_admins', ARRAY['user_id'], true), ('page_followers', ARRAY['user_id'], true),
    ('page_posts', ARRAY['author_id'], true), ('page_post_views', ARRAY['viewer_id'], true),
    ('marketplace_listings', ARRAY['seller_id'], true), ('job_listings', ARRAY['poster_id'], true),
    ('fundraisers', ARRAY['organizer_id'], true), ('fundraiser_pledges', ARRAY['user_id'], true),
    ('live_streams', ARRAY['host_id'], true), ('live_stream_messages', ARRAY['user_id'], true),
    ('live_stream_viewers', ARRAY['viewer_id'], true), ('live_stream_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('playlists', ARRAY['user_id'], true), ('wallets', ARRAY['user_id'], true), ('push_subscriptions', ARRAY['user_id'], false),
    ('pixel_verification_requests', ARRAY['user_id'], true), ('admin_users', ARRAY['user_id'], false),
    ('profile_details', ARRAY['user_id'], true), ('profile_experiences', ARRAY['user_id'], true), ('birthdays', ARRAY['user_id'], true), ('sign_in_checks', ARRAY['user_id'], false),
    ('memberships', ARRAY['user_id'], true), ('membership_payments', ARRAY['user_id'], true),
    ('aura_members', ARRAY['user_id'], true), ('aura_entries', ARRAY['user_id'], true), ('aura_results', ARRAY['user_id'], true), ('aura_gifts', ARRAY['giver_id', 'receiver_id'], false),
    ('crew_members', ARRAY['user_id'], true), ('crew_invites', ARRAY['user_id', 'invited_by'], true),
    ('shop_owned', ARRAY['user_id'], true), ('shop_wearing', ARRAY['user_id'], true), ('token_gifts', ARRAY['user_id'], true),
    ('contact_settings', ARRAY['user_id'], true),
    ('message_choices', ARRAY['user_id', 'other_id'], false),
    ('chat_group_invites', ARRAY['user_id', 'invited_by'], false),
    ('post_tags', ARRAY['user_id'], true), ('hidden_posts', ARRAY['user_id'], true),
    ('comment_reactions', ARRAY['user_id'], true), ('reel_comment_reactions', ARRAY['user_id'], true),
    ('group_calls', ARRAY['started_by'], true), ('group_call_people', ARRAY['user_id'], true), ('group_call_signals', ARRAY['sender_id', 'recipient_id'], false),
    ('community_comments', ARRAY['user_id'], true), ('community_reactions', ARRAY['user_id'], true),
    ('chat_settings', ARRAY['user_id', 'other_id'], false), ('saved_listings', ARRAY['user_id'], true),
    ('chat_poll_votes', ARRAY['user_id'], true), ('chat_timers', ARRAY['user_low_id', 'user_high_id'], false),
    ('profiles', ARRAY['id'], true);
$function$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _table RECORD;
  _heir RECORD;
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  -- Groups with a moderator carry on under them; the rest go with the account.
  FOR _heir IN
    SELECT DISTINCT ON (g.id) g.id AS group_id, m.user_id FROM public.community_groups g
    JOIN public.community_group_members m ON m.group_id = g.id AND m.role = 'moderator' AND m.status = 'active' AND m.user_id <> _uid
    WHERE g.created_by = _uid ORDER BY g.id, m.created_at
  LOOP
    UPDATE public.community_groups SET created_by = _heir.user_id WHERE id = _heir.group_id;
    UPDATE public.community_group_members SET role = 'owner' WHERE group_id = _heir.group_id AND user_id = _heir.user_id;
  END LOOP;
  UPDATE public.chat_groups SET avatar_url = NULL WHERE avatar_url LIKE '%/' || _uid || '/groups/%'; -- a group carries on, without this person's photo
  PERFORM set_config('pixel.files_handled', '1', true); -- the app removes this person's own files
  FOR _table IN SELECT * FROM public.personal_tables() LOOP
    EXECUTE format('DELETE FROM public.%I t WHERE %s', _table.name, public.owner_condition(_table.owner_columns)) USING _uid;
  END LOOP;
  -- Kept for a child, so deleting and starting again doesn't get round the age limit.
  DELETE FROM public.account_private WHERE user_id = _uid AND NOT public.is_underage(_uid);
  INSERT INTO public.deleted_accounts (user_id) VALUES (_uid) ON CONFLICT (user_id) DO UPDATE SET deleted_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.chat_state(_other UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL AND public.second_factor_ok() THEN jsonb_build_object(
    'request', NOT public.chat_is_open(auth.uid(), _other)
      AND EXISTS (SELECT 1 FROM public.messages m WHERE m.sender_id = _other AND m.receiver_id = auth.uid()),
    'waiting', NOT public.chat_is_open(_other, auth.uid()),
    'disappear_after', coalesce((SELECT t.seconds FROM public.chat_timers t WHERE t.user_low_id = least(auth.uid(), _other) AND t.user_high_id = greatest(auth.uid(), _other)), 0),
    'left', GREATEST(0, 3 - (SELECT count(*) FROM public.messages m WHERE m.sender_id = auth.uid() AND m.receiver_id = _other))
  ) END;
$$;

DROP FUNCTION IF EXISTS public.my_chat_groups();
CREATE OR REPLACE FUNCTION public.my_chat_groups()
RETURNS TABLE (id UUID, name TEXT, muted BOOLEAN, unread BIGINT, last_message TEXT, last_from TEXT, last_at TIMESTAMPTZ, avatar_url TEXT, description TEXT, disappear_after INTEGER, owner BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.id, g.name, m.muted,
    (SELECT count(*) FROM public.group_messages x WHERE x.group_id = g.id AND x.created_at > m.read_at AND x.sender_id <> m.user_id AND x.content !~ '^\[notice\]' AND (x.expires_at IS NULL OR x.expires_at > now())),
    left(CASE WHEN l.content ~ '^\[(poll|file)\]' THEN public.message_preview(l.content) ELSE l.content END, 150), CASE WHEN l.sender_id = m.user_id THEN 'You' ELSE p.username END, l.created_at,
    g.avatar_url, nullif(g.description, ''), coalesce(g.disappear_after, 0), g.created_by = m.user_id
  FROM public.chat_group_members m JOIN public.chat_groups g ON g.id = m.group_id
  LEFT JOIN LATERAL (SELECT x.content, x.sender_id, x.created_at FROM public.group_messages x WHERE x.group_id = g.id AND (x.expires_at IS NULL OR x.expires_at > now()) ORDER BY x.created_at DESC LIMIT 1) l ON true
  LEFT JOIN public.profiles p ON p.id = l.sender_id
  WHERE m.user_id = auth.uid() AND public.second_factor_ok()
  ORDER BY coalesce(l.created_at, m.joined_at) DESC;
$$;


REVOKE ALL ON FUNCTION public.media_base(), public.valid_chat_poll(TEXT), public.check_chat_message(), public.write_chat_notice(UUID, UUID, TEXT), public.after_group_photo_gone(),
  public.remove_expired_messages(), public.my_chat_groups(), public.update_chat_group(UUID, TEXT, TEXT, TEXT), public.pin_chat_message(TEXT, UUID, BOOLEAN),
  public.vote_in_chat_poll(TEXT, UUID, INTEGER[]), public.set_chat_timer(UUID, UUID, INTEGER), public.file_expired(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_chat_groups(), public.update_chat_group(UUID, TEXT, TEXT, TEXT), public.pin_chat_message(TEXT, UUID, BOOLEAN),
  public.vote_in_chat_poll(TEXT, UUID, INTEGER[]), public.set_chat_timer(UUID, UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.file_expired(TEXT, TEXT) TO anon; -- the Worker asks; it only says whether a file is already due to go
