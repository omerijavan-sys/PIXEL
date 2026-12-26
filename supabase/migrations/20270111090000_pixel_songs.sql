-- Songs that PIXEL artists upload themselves. The files live in the pixel-media Worker's posts bucket under
-- <user id>/songs/, so they play straight from PIXEL (and keep playing with the app closed on Android).
-- Uploading means confirming the right to share the song; anyone can report one (intellectual property
-- included), and the team removes it with the usual report tools, which also deletes the files.

CREATE TABLE IF NOT EXISTS pixel.songs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES pixel.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  artist TEXT NOT NULL CHECK (char_length(btrim(artist)) BETWEEN 1 AND 80),
  genre TEXT CHECK (genre IN ('afrobeats', 'bongo', 'amapiano', 'gospel', 'hiphop', 'rnb', 'pop', 'reggae', 'dancehall', 'electronic', 'benga', 'other')),
  audio_url TEXT NOT NULL,
  cover_url TEXT,
  duration INTEGER NOT NULL CHECK (duration BETWEEN 1 AND 1200),
  rights_confirmed BOOLEAN NOT NULL CHECK (rights_confirmed),
  plays INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Only files in the uploader's own folder of PIXEL's media store.
  CONSTRAINT songs_audio_is_theirs CHECK (audio_url ~ ('^https://pixel-media\.omerijavan\.workers\.dev/m/posts/' || user_id::text || '/songs/[A-Za-z0-9._-]+$')),
  CONSTRAINT songs_cover_is_theirs CHECK (cover_url IS NULL OR cover_url ~ ('^https://pixel-media\.omerijavan\.workers\.dev/m/posts/' || user_id::text || '/songs/[A-Za-z0-9._-]+$'))
);
CREATE INDEX IF NOT EXISTS songs_new_idx ON pixel.songs (created_at DESC);
CREATE INDEX IF NOT EXISTS songs_user_idx ON pixel.songs (user_id, created_at DESC);
ALTER TABLE pixel.songs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pixel.songs FROM anon, authenticated;
GRANT SELECT ON pixel.songs TO anon, authenticated;
GRANT INSERT (user_id, title, artist, genre, audio_url, cover_url, duration, rights_confirmed), UPDATE (title, artist, genre), DELETE ON pixel.songs TO authenticated;
GRANT ALL ON pixel.songs TO service_role;
DROP POLICY IF EXISTS "Songs are visible with their profile" ON pixel.songs;
CREATE POLICY "Songs are visible with their profile" ON pixel.songs FOR SELECT
  USING (pixel.can_view_profile(user_id) AND ((SELECT auth.uid()) IS NULL OR NOT pixel.users_block_each_other((SELECT auth.uid()), user_id)));
DROP POLICY IF EXISTS "People upload their own songs" ON pixel.songs;
CREATE POLICY "People upload their own songs" ON pixel.songs FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT pixel.can_participate()));
DROP POLICY IF EXISTS "People change their own songs" ON pixel.songs;
CREATE POLICY "People change their own songs" ON pixel.songs FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) AND (SELECT pixel.can_participate())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "People delete their own songs" ON pixel.songs;
CREATE POLICY "People delete their own songs" ON pixel.songs FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Two-factor code required" ON pixel.songs;
CREATE POLICY "Two-factor code required" ON pixel.songs AS RESTRICTIVE TO authenticated USING ((SELECT pixel.second_factor_ok())) WITH CHECK ((SELECT pixel.second_factor_ok()));

-- At most 20 new songs a day each, so the shelf can't be flooded.
CREATE OR REPLACE FUNCTION pixel.limit_new_songs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT count(*) FROM pixel.songs WHERE user_id = NEW.user_id AND created_at > now() - INTERVAL '1 day') >= 20 THEN
    RAISE EXCEPTION 'You''ve shared 20 songs today. Try again tomorrow.';
  END IF;
  NEW.plays := 0;
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS limit_new_songs ON pixel.songs;
CREATE TRIGGER limit_new_songs BEFORE INSERT ON pixel.songs FOR EACH ROW EXECUTE FUNCTION pixel.limit_new_songs();

-- One play counted per person, song and day.
CREATE TABLE IF NOT EXISTS pixel.song_plays (
  user_id UUID NOT NULL REFERENCES pixel.profiles(id) ON DELETE CASCADE,
  song_id UUID NOT NULL REFERENCES pixel.songs(id) ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Nairobi')::date,
  PRIMARY KEY (user_id, song_id, day)
);
ALTER TABLE pixel.song_plays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pixel.song_plays FROM anon, authenticated;
GRANT ALL ON pixel.song_plays TO service_role;

CREATE OR REPLACE FUNCTION pixel.count_song_play(_song UUID)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _uid UUID := auth.uid();
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pixel.songs s WHERE s.id = _song AND s.user_id <> _uid AND pixel.can_view_profile(s.user_id)) THEN RETURN; END IF;
  INSERT INTO pixel.song_plays (user_id, song_id) VALUES (_uid, _song) ON CONFLICT DO NOTHING;
  IF FOUND THEN UPDATE pixel.songs SET plays = plays + 1 WHERE id = _song; END IF;
END $$;
REVOKE ALL ON FUNCTION pixel.count_song_play(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pixel.count_song_play(UUID) TO authenticated;

-- Songs can be reported and removed like everything else people share.
DO $do$
DECLARE _def text;
BEGIN
  _def := pg_get_functiondef('pixel.report_table(text)'::regprocedure);
  IF position('''song''' IN _def) = 0 THEN
    _def := replace(_def, 'WHEN ''live_message'' THEN ''live_stream_messages''', 'WHEN ''live_message'' THEN ''live_stream_messages'' WHEN ''song'' THEN ''songs''');
    IF position('''song''' IN _def) = 0 THEN RAISE EXCEPTION 'report_table() changed shape; add song by hand'; END IF;
    EXECUTE _def;
  END IF;

  _def := pg_get_functiondef('pixel.report_content(text, uuid, text, text)'::regprocedure);
  IF position('WHEN ''song''' IN _def) = 0 THEN
    _def := replace(_def, '    ELSE RAISE EXCEPTION ''This can''''t be reported'';',
      '    WHEN ''song'' THEN SELECT user_id, concat_ws(E''\n'', title, artist, audio_url, cover_url) INTO _owner, _copy FROM pixel.songs
      WHERE id = _id AND pixel.can_view_profile(user_id) AND NOT pixel.users_block_each_other(_uid, user_id);
    ELSE RAISE EXCEPTION ''This can''''t be reported'';');
    IF position('WHEN ''song''' IN _def) = 0 THEN RAISE EXCEPTION 'report_content() changed shape; add song by hand'; END IF;
    EXECUTE _def;
  END IF;

  -- songs and song_plays hold personal data, so data export and account deletion must know them.
  _def := pg_get_functiondef('pixel.personal_tables()'::regprocedure);
  IF position('''songs''' IN _def) = 0 THEN
    _def := replace(_def, '(''profiles'', ARRAY[''id''], true);', '(''songs'', ARRAY[''user_id''], true), (''song_plays'', ARRAY[''user_id''], false), (''profiles'', ARRAY[''id''], true);');
    IF position('''songs''' IN _def) = 0 THEN RAISE EXCEPTION 'personal_tables() changed shape; add songs by hand'; END IF;
    EXECUTE _def;
  END IF;
END
$do$;
