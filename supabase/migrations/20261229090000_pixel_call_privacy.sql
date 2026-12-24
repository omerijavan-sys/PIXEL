-- People choose who can call them, now that calls reach phones with PIXEL closed.

-- No row means "connections": friends and people you follow.
CREATE TABLE IF NOT EXISTS public.contact_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  calls_from TEXT NOT NULL DEFAULT 'connections' CHECK (calls_from IN ('everyone', 'connections', 'nobody'))
);
ALTER TABLE public.contact_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.contact_settings TO authenticated;
DROP POLICY IF EXISTS "People manage their own contact settings" ON public.contact_settings;
CREATE POLICY "People manage their own contact settings" ON public.contact_settings FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Two-factor code required" ON public.contact_settings;
CREATE POLICY "Two-factor code required" ON public.contact_settings AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.second_factor_ok())) WITH CHECK ((SELECT public.second_factor_ok()));

-- As before, and now with the call setting.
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
    ('profiles', ARRAY['id'], true);
$function$;

-- Whether someone takes calls from the signed-in person. Someone who called you can be called back for a day.
CREATE OR REPLACE FUNCTION public.accepts_my_call(_receiver UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND _receiver <> auth.uid() AND CASE COALESCE((SELECT s.calls_from FROM public.contact_settings s WHERE s.user_id = _receiver), 'connections')
    WHEN 'everyone' THEN true
    WHEN 'nobody' THEN false
    ELSE public.are_friends(_receiver, auth.uid())
      OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = _receiver AND f.following_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.call_sessions c WHERE c.caller_id = _receiver AND c.receiver_id = auth.uid() AND c.created_at > now() - INTERVAL '1 day')
  END;
$$;
REVOKE ALL ON FUNCTION public.accepts_my_call(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accepts_my_call(UUID) TO authenticated;

DROP POLICY IF EXISTS "Only people they take calls from" ON public.call_sessions;
CREATE POLICY "Only people they take calls from" ON public.call_sessions AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.accepts_my_call(receiver_id));

-- A call can be answered or ended, but not pointed at someone else, and its time is the server's.
REVOKE INSERT, UPDATE ON public.call_sessions FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, caller_id, receiver_id, call_type, status) ON public.call_sessions TO authenticated;
GRANT UPDATE (status, ended_at) ON public.call_sessions TO authenticated;
