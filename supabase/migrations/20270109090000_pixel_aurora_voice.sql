-- Aurora's voice in PIXEL: each spoken request counts toward a daily allowance that depends on the PIXEL plan.
-- The numbers are placeholders; change them in pixel.voice_limits (level 0 = no plan, 1 Spark, 2 Nova, 3 Eclipse).

CREATE TABLE IF NOT EXISTS pixel.voice_limits (
  level integer PRIMARY KEY CHECK (level BETWEEN 0 AND 10),
  daily_requests integer NOT NULL CHECK (daily_requests >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO pixel.voice_limits (level, daily_requests) VALUES (0, 10), (1, 40), (2, 120), (3, 400)
ON CONFLICT (level) DO NOTHING;
ALTER TABLE pixel.voice_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can read voice limits" ON pixel.voice_limits;
CREATE POLICY "Anyone can read voice limits" ON pixel.voice_limits FOR SELECT USING (true);
GRANT SELECT ON pixel.voice_limits TO anon, authenticated;

CREATE TABLE IF NOT EXISTS pixel.voice_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
ALTER TABLE pixel.voice_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "People see their own voice use" ON pixel.voice_usage;
CREATE POLICY "People see their own voice use" ON pixel.voice_usage FOR SELECT USING (user_id = auth.uid());
GRANT SELECT ON pixel.voice_usage TO authenticated;

-- Today's allowance for the signed-in person. Days follow Nairobi time, like the rest of PIXEL's daily limits.
CREATE OR REPLACE FUNCTION pixel.voice_allowance()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _level integer;
  _limit integer;
  _used integer;
  _team boolean;
BEGIN
  IF _uid IS NULL THEN RETURN jsonb_build_object('allowed', false, 'reason', 'signed_out'); END IF;
  _level := pixel.effective_level(_uid);
  _team := pixel.team_level(_uid) >= 1;
  SELECT daily_requests INTO _limit FROM pixel.voice_limits WHERE level <= _level ORDER BY level DESC LIMIT 1;
  SELECT requests INTO _used FROM pixel.voice_usage WHERE user_id = _uid AND day = (now() AT TIME ZONE 'Africa/Nairobi')::date;
  _used := coalesce(_used, 0);
  _limit := coalesce(_limit, 0);
  RETURN jsonb_build_object('level', _level, 'limit', CASE WHEN _team THEN NULL ELSE _limit END, 'used', _used,
    'allowed', _team OR _used < _limit);
END;
$function$;

-- Counts one spoken request, if today's allowance has room. Only PIXEL's pixel-aurora function calls this.
CREATE OR REPLACE FUNCTION pixel.use_voice_request(_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _level integer := pixel.effective_level(_uid);
  _team boolean := pixel.team_level(_uid) >= 1;
  _today date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
  _limit integer;
  _used integer;
BEGIN
  SELECT daily_requests INTO _limit FROM pixel.voice_limits WHERE level <= _level ORDER BY level DESC LIMIT 1;
  _limit := coalesce(_limit, 0);
  INSERT INTO pixel.voice_usage (user_id, day, requests) VALUES (_uid, _today, 0) ON CONFLICT DO NOTHING;
  SELECT requests INTO _used FROM pixel.voice_usage WHERE user_id = _uid AND day = _today FOR UPDATE;
  IF NOT _team AND _used >= _limit THEN
    RETURN jsonb_build_object('allowed', false, 'level', _level, 'limit', _limit, 'used', _used);
  END IF;
  UPDATE pixel.voice_usage SET requests = requests + 1 WHERE user_id = _uid AND day = _today;
  RETURN jsonb_build_object('allowed', true, 'level', _level, 'limit', CASE WHEN _team THEN NULL ELSE _limit END, 'used', _used + 1);
END;
$function$;

REVOKE ALL ON FUNCTION pixel.voice_allowance() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pixel.voice_allowance() TO authenticated;
REVOKE ALL ON FUNCTION pixel.use_voice_request(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION pixel.use_voice_request(uuid) TO service_role;

-- voice_usage holds personal data, so data export and account deletion must know it.
DO $do$
DECLARE _def text := pg_get_functiondef('pixel.personal_tables()'::regprocedure);
BEGIN
  IF position('''voice_usage''' IN _def) = 0 THEN
    _def := replace(_def, '(''profiles'', ARRAY[''id''], true);', '(''voice_usage'', ARRAY[''user_id''], true), (''profiles'', ARRAY[''id''], true);');
    IF position('''voice_usage''' IN _def) = 0 THEN RAISE EXCEPTION 'personal_tables() changed shape; add voice_usage by hand'; END IF;
    EXECUTE _def;
  END IF;
END
$do$;
