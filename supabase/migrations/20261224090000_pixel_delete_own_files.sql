-- Deleting your own post, story, reel or listing now takes its photo or video offline too.
-- Anything under an open report stays until a moderator has decided, then goes the usual way.

ALTER TABLE public.removed_files ADD COLUMN IF NOT EXISTS content_id UUID;

-- True while a report about the content a file came from is still open.
CREATE OR REPLACE FUNCTION public.file_under_review(_content_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = _content_id AND r.status IN ('pending', 'reviewing'));
$$;
REVOKE ALL ON FUNCTION public.file_under_review(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.files_to_remove()
RETURNS TABLE (bucket TEXT, path TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN QUERY SELECT f.bucket, f.path FROM public.removed_files f
    WHERE f.done_at IS NULL AND NOT public.file_under_review(f.content_id) ORDER BY f.created_at LIMIT 100;
END $$;

CREATE OR REPLACE FUNCTION public.removal_allowed(_bucket TEXT, _path TEXT)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_moderator();
  RETURN (SELECT CASE WHEN f.hold THEN 'hold' ELSE 'delete' END FROM public.removed_files f
    WHERE f.bucket = _bucket AND f.path = _path AND f.done_at IS NULL AND NOT public.file_under_review(f.content_id));
END $$;

-- Deletes the caller's own content and returns the links of files nothing of theirs uses any more.
CREATE OR REPLACE FUNCTION public.delete_my_content(_type TEXT, _id UUID)
RETURNS TEXT[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid UUID := auth.uid();
  _table TEXT := CASE WHEN _type IN ('post', 'reel', 'story', 'listing') THEN public.report_table(_type) END;
  _owner TEXT := CASE WHEN _type = 'listing' THEN 'seller_id' ELSE 'user_id' END;
  _content TEXT;
  _urls TEXT[];
BEGIN
  IF _uid IS NULL OR NOT public.second_factor_ok() THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _table IS NULL THEN RAISE EXCEPTION 'This can''t be deleted'; END IF;
  EXECUTE format('DELETE FROM public.%I t WHERE t.id = $1 AND t.%I = $2 RETURNING to_jsonb(t)::text', _table, _owner) INTO _content USING _id, _uid;
  IF _content IS NULL THEN RAISE EXCEPTION 'This is no longer available'; END IF;
  _urls := ARRAY(SELECT DISTINCT m[1] FROM regexp_matches(_content, '(https?://[^"\s\\<>]+/' || _uid || '/[^"\s\\<>]+)', 'g') m
    EXCEPT SELECT unnest(public.my_media_urls()));
  IF public.file_under_review(_id) THEN
    INSERT INTO public.removed_files (bucket, path, hold, content_id)
      SELECT DISTINCT m[1], m[2], EXISTS (SELECT 1 FROM public.content_reports r WHERE r.content_id = _id AND r.reason = 'child_safety'), _id
      FROM unnest(_urls) u, regexp_matches(u, '/m/(posts|reels|avatars)/(' || _uid || '/[^?#]+)') m
      ON CONFLICT (bucket, path) DO UPDATE SET hold = removed_files.hold OR EXCLUDED.hold, content_id = EXCLUDED.content_id, done_at = NULL;
    RETURN '{}';
  END IF;
  RETURN _urls;
END $$;
REVOKE ALL ON FUNCTION public.delete_my_content(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_content(TEXT, UUID) TO authenticated;
