-- PIXEL admins and owners can message anyone: their messages arrive in the inbox, not as a request,
-- with no limit on photos, GIFs or how many they send. Blocks still apply. Moderators keep the usual rules.
-- chat_is_open() is what check_message_request(), chat_state() and my_message_requests() all ask,
-- so the rule holds on the server and the app shows the chat as open.
CREATE OR REPLACE FUNCTION pixel.chat_is_open(_owner uuid, _other uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT _owner = _other
    OR EXISTS (SELECT 1 FROM pixel.message_choices c WHERE c.user_id = _owner AND c.other_id = _other AND c.choice = 'accepted')
    OR EXISTS (SELECT 1 FROM pixel.follows f WHERE f.follower_id = _owner AND f.following_id = _other)
    OR pixel.are_friends(_owner, _other)
    OR pixel.team_level(_other) >= 2;
$function$;

-- The PIXEL team's official account shows as PIXEL Official in PIXEL. Its Primegram X profile is a
-- different table (public.profiles) and keeps its own name.
UPDATE pixel.profiles SET full_name = 'PIXEL Official' WHERE username = 'officialprimegram.app';
