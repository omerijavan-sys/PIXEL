CREATE TABLE public.live_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
  status TEXT NOT NULL DEFAULT 'starting' CHECK (status IN ('starting', 'live', 'ended')),
  max_viewers SMALLINT NOT NULL DEFAULT 4 CHECK (max_viewers BETWEEN 1 AND 4),
  heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX live_streams_live_heartbeat_idx
  ON public.live_streams (heartbeat_at DESC)
  WHERE status = 'live';

CREATE TABLE public.live_stream_viewers (
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (stream_id, viewer_id)
);

CREATE INDEX live_stream_viewers_active_idx
  ON public.live_stream_viewers (stream_id, joined_at DESC);

CREATE TABLE public.live_stream_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  signal_type TEXT NOT NULL CHECK (signal_type IN ('join', 'offer', 'answer', 'ice')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sender_id <> recipient_id)
);

CREATE INDEX live_stream_signals_recipient_idx
  ON public.live_stream_signals (recipient_id, created_at);

CREATE TABLE public.live_stream_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX live_stream_messages_stream_idx
  ON public.live_stream_messages (stream_id, created_at DESC);

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_stream_viewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_stream_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_stream_messages ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.live_streams TO authenticated;
GRANT SELECT ON public.live_stream_viewers TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.live_stream_signals TO authenticated;
GRANT SELECT, INSERT ON public.live_stream_messages TO authenticated;

CREATE POLICY "Followers and hosts can view active live streams"
ON public.live_streams FOR SELECT TO authenticated
USING (
  heartbeat_at > now() - interval '1 minute'
  AND status IN ('starting', 'live', 'ended')
  AND (
    host_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.follows f
      WHERE f.follower_id = (SELECT auth.uid())
        AND f.following_id = live_streams.host_id
    )
  )
);

CREATE POLICY "Users can start their own live streams"
ON public.live_streams FOR INSERT TO authenticated
WITH CHECK (
  host_id = (SELECT auth.uid())
  AND status = 'starting'
  AND max_viewers <= 4
);

CREATE POLICY "Hosts can update their own live streams"
ON public.live_streams FOR UPDATE TO authenticated
USING (host_id = (SELECT auth.uid()))
WITH CHECK (host_id = (SELECT auth.uid()));

CREATE POLICY "Hosts and viewers can see live stream seats"
ON public.live_stream_viewers FOR SELECT TO authenticated
USING (
  viewer_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = live_stream_viewers.stream_id
      AND s.host_id = (SELECT auth.uid())
  )
);

CREATE POLICY "Participants can receive addressed live stream signals"
ON public.live_stream_signals FOR SELECT TO authenticated
USING (
  recipient_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = live_stream_signals.stream_id
      AND s.status IN ('starting', 'live')
      AND s.heartbeat_at > now() - interval '1 minute'
      AND (
        s.host_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.live_stream_viewers v
          WHERE v.stream_id = s.id
            AND v.viewer_id = (SELECT auth.uid())
            AND v.joined_at > now() - interval '1 minute'
        )
      )
  )
);

CREATE POLICY "Live stream participants can send addressed signals"
ON public.live_stream_signals FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = live_stream_signals.stream_id
      AND s.status IN ('starting', 'live')
      AND s.heartbeat_at > now() - interval '1 minute'
      AND (
        (
          s.host_id = (SELECT auth.uid())
          AND EXISTS (
            SELECT 1 FROM public.live_stream_viewers v
            WHERE v.stream_id = s.id
              AND v.viewer_id = live_stream_signals.recipient_id
              AND v.joined_at > now() - interval '1 minute'
          )
        )
        OR (
          live_stream_signals.recipient_id = s.host_id
          AND EXISTS (
            SELECT 1 FROM public.live_stream_viewers v
            WHERE v.stream_id = s.id
              AND v.viewer_id = (SELECT auth.uid())
              AND v.joined_at > now() - interval '1 minute'
          )
        )
      )
  )
);

CREATE POLICY "Recipients can remove consumed live stream signals"
ON public.live_stream_signals FOR DELETE TO authenticated
USING (recipient_id = (SELECT auth.uid()));

CREATE POLICY "Followers and hosts can read live stream chat"
ON public.live_stream_messages FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = live_stream_messages.stream_id
      AND s.status = 'live'
      AND s.heartbeat_at > now() - interval '1 minute'
      AND (
        s.host_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.follower_id = (SELECT auth.uid())
            AND f.following_id = s.host_id
        )
      )
  )
);

CREATE POLICY "Followers and hosts can send live stream chat"
ON public.live_stream_messages FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.live_streams s
    WHERE s.id = live_stream_messages.stream_id
      AND s.status = 'live'
      AND s.heartbeat_at > now() - interval '1 minute'
      AND (
        s.host_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.follower_id = (SELECT auth.uid())
            AND f.following_id = s.host_id
        )
      )
  )
);

CREATE OR REPLACE FUNCTION public.join_live_stream(p_stream_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_host_id UUID;
  v_status TEXT;
  v_max_viewers SMALLINT;
  v_active_viewers INTEGER;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT s.host_id, s.status, s.max_viewers
  INTO v_host_id, v_status, v_max_viewers
  FROM public.live_streams s
  WHERE s.id = p_stream_id
    AND s.heartbeat_at > now() - interval '1 minute'
  FOR UPDATE;

  IF NOT FOUND OR v_status <> 'live' THEN
    RAISE EXCEPTION 'This live stream is no longer available';
  END IF;
  IF v_host_id = v_user_id THEN
    RAISE EXCEPTION 'Hosts cannot join their own stream as a viewer';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.follows f
    WHERE f.follower_id = v_user_id
      AND f.following_id = v_host_id
  ) THEN
    RAISE EXCEPTION 'Follow the host to join this private stream';
  END IF;

  DELETE FROM public.live_stream_viewers v
  WHERE v.stream_id = p_stream_id
    AND v.joined_at <= now() - interval '1 minute';

  SELECT count(*)::INTEGER
  INTO v_active_viewers
  FROM public.live_stream_viewers v
  WHERE v.stream_id = p_stream_id
    AND v.joined_at > now() - interval '1 minute'
    AND v.viewer_id <> v_user_id;

  IF v_active_viewers >= v_max_viewers
     AND NOT EXISTS (
       SELECT 1 FROM public.live_stream_viewers v
       WHERE v.stream_id = p_stream_id
         AND v.viewer_id = v_user_id
         AND v.joined_at > now() - interval '1 minute'
     ) THEN
    RAISE EXCEPTION 'This stream has reached its four-viewer limit';
  END IF;

  INSERT INTO public.live_stream_viewers (stream_id, viewer_id, joined_at)
  VALUES (p_stream_id, v_user_id, now())
  ON CONFLICT (stream_id, viewer_id)
  DO UPDATE SET joined_at = EXCLUDED.joined_at;

  RETURN v_active_viewers + 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.heartbeat_live_stream(p_stream_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.live_streams
  SET heartbeat_at = now()
  WHERE id = p_stream_id
    AND host_id = auth.uid()
    AND status = 'live';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Live stream not found or no longer active';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_live_stream(p_stream_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.live_stream_viewers
  WHERE stream_id = p_stream_id
    AND viewer_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.end_live_stream(p_stream_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.live_streams
  SET status = 'ended', ended_at = now(), heartbeat_at = now()
  WHERE id = p_stream_id
    AND host_id = auth.uid()
    AND status IN ('starting', 'live');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Live stream not found or already ended';
  END IF;

  DELETE FROM public.live_stream_viewers
  WHERE stream_id = p_stream_id;
  DELETE FROM public.live_stream_signals
  WHERE stream_id = p_stream_id;
END;
$$;

REVOKE ALL ON FUNCTION public.join_live_stream(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.heartbeat_live_stream(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.leave_live_stream(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.end_live_stream(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_live_stream(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.heartbeat_live_stream(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_live_stream(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_live_stream(UUID) TO authenticated;

ALTER PUBLICATION supabase_realtime ADD TABLE public.live_streams;
ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_viewers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_signals;
ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_messages;
