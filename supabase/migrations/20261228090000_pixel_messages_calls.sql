-- Replying to and unsending messages, and calls that reach a phone with PIXEL closed.

-- The message this one answers. Not a foreign key: a reply stays when the message it answers is unsent, and then says so.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS reply_to UUID;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS reply_to UUID;

-- As before, and now for messages. A voice note is stored as "link|seconds", so links stop at "|".
CREATE OR REPLACE FUNCTION public.delete_my_content(_type text, _id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _table TEXT := CASE WHEN _type IN ('post', 'reel', 'story', 'listing', 'message', 'group_message') THEN public.report_table(_type) END;
  _owner TEXT := CASE _type WHEN 'listing' THEN 'seller_id' WHEN 'message' THEN 'sender_id' WHEN 'group_message' THEN 'sender_id' ELSE 'user_id' END;
  _content TEXT;
  _urls TEXT[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _table IS NULL THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  EXECUTE format('DELETE FROM public.%I t WHERE t.id = $1 AND t.%I = $2 RETURNING to_jsonb(t)::text', _table, _owner) INTO _content USING _id, _uid;
  IF _content IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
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

-- As before, with the same "|" fix: until now voice notes stayed online after their account or message was removed.
CREATE OR REPLACE FUNCTION public.my_media_urls()
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _table RECORD;
  _found TEXT[];
  _urls TEXT[] := '{}';
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  FOR _table IN SELECT * FROM public.personal_tables() LOOP
    EXECUTE format('SELECT array_agg(DISTINCT m[1]) FROM public.%I t, regexp_matches(to_jsonb(t)::text, $2, ''g'') m WHERE %s',
      _table.name, public.owner_condition(_table.owner_columns))
      INTO _found USING _uid, '(https?://[^"\s\\<>]+/' || _uid || '/[^"\s\\<>|]+)';
    _urls := _urls || coalesce(_found, '{}');
  END LOOP;
  RETURN ARRAY(SELECT DISTINCT unnest(_urls));
END $function$;
CREATE OR REPLACE FUNCTION public.moderate_report(_report_id uuid, _action text, _days integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _report public.content_reports;
BEGIN
  PERFORM public.assert_moderator();
  SELECT * INTO _report FROM public.content_reports WHERE id = _report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found'; END IF;
  IF _action = 'remove' THEN
    IF NOT public.content_exists(_report.content_type, _report.content_id) THEN RAISE EXCEPTION 'There is nothing left to remove'; END IF;
    -- The row is about to go, so note which of the author's files it used. A moderator's app then removes them.
    EXECUTE format('INSERT INTO public.removed_files (bucket, path, hold)
        SELECT DISTINCT m[1], m[2], $3 FROM public.%I t, regexp_matches(to_jsonb(t)::text, $2, ''g'') m WHERE t.id = $1
        ON CONFLICT (bucket, path) DO UPDATE SET hold = removed_files.hold OR EXCLUDED.hold, done_at = NULL', public.report_table(_report.content_type))
      USING _report.content_id, '/m/(posts|reels|avatars)/(' || _report.target_user_id || '/[^"\s\\<>?#|]+)',
        EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_type = _report.content_type AND r.content_id = _report.content_id AND r.reason = 'child_safety');
    EXECUTE format('DELETE FROM public.%I WHERE id = $1', public.report_table(_report.content_type)) USING _report.content_id;
    INSERT INTO public.notifications (user_id, type, title, body) VALUES (_report.target_user_id, 'moderation',
      'We removed your ' || replace(_report.content_type, '_', ' '), 'It broke the Community Rules. Repeated breaches can lead to suspension.');
  ELSIF _action = 'suspend' THEN
    IF public.is_admin(_report.target_user_id) THEN RAISE EXCEPTION 'Admins can''t be suspended'; END IF;
    IF _days IS NOT NULL AND _days NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'Choose between 1 and 365 days'; END IF;
    INSERT INTO public.account_suspensions (user_id, reason, suspended_until, created_by)
    VALUES (_report.target_user_id, _report.reason, now() + make_interval(days => _days), auth.uid())
    ON CONFLICT (user_id) DO UPDATE SET reason = EXCLUDED.reason, suspended_until = EXCLUDED.suspended_until,
      created_by = EXCLUDED.created_by, created_at = now();
    UPDATE public.live_streams SET status = 'ended', ended_at = now() WHERE host_id = _report.target_user_id AND status IN ('starting', 'live');
  ELSIF _action IS DISTINCT FROM 'dismiss' THEN
    RAISE EXCEPTION 'Unknown action';
  END IF;
  UPDATE public.content_reports SET status = CASE WHEN _action = 'dismiss' THEN 'dismissed' ELSE 'resolved' END
    WHERE content_type = _report.content_type AND content_id = _report.content_id AND status IN ('pending', 'reviewing');
  INSERT INTO public.moderation_actions (admin_id, target_user_id, action, content_type, content_id, snapshot, note)
  VALUES (auth.uid(), _report.target_user_id, _action, _report.content_type, _report.content_id, _report.snapshot,
    CASE WHEN _action = 'suspend' THEN coalesce(_days || ' days', 'until lifted') END);
END $function$;

-- Tells the other person about a call through their notifications, which also reaches phones with PIXEL closed.
CREATE OR REPLACE FUNCTION public.notify_new_call()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'ringing' AND NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = NEW.receiver_id AND from_user_id = NEW.caller_id
      AND type = 'call' AND created_at > now() - INTERVAL '20 seconds') THEN
    INSERT INTO public.notifications (user_id, from_user_id, type, title, body)
      SELECT NEW.receiver_id, NEW.caller_id, 'call', '@' || p.username || ' called you', CASE NEW.call_type WHEN 'video' THEN 'Video call' ELSE 'Voice call' END
      FROM public.profiles p WHERE p.id = NEW.caller_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.notify_new_call() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS notify_new_call ON public.call_sessions;
CREATE TRIGGER notify_new_call AFTER INSERT ON public.call_sessions FOR EACH ROW EXECUTE FUNCTION public.notify_new_call();
