-- Remove the blanket read policies on likes and comments.
--
-- drizzle/migrations/0000_migration.sql and 0001_comments_signed_in_read.sql
-- added "Likes are viewable by signed-in users" and "Comments are viewable by
-- signed-in users" (USING auth.uid() IS NOT NULL). Later migrations added
-- "... visible with their post" policies that check can_view_post, but they
-- never dropped these older ones. Postgres allows a row when any permissive
-- policy allows it, so every signed-in user could still read every like and
-- comment, whatever the post's audience, the author's privacy, or a block.
DROP POLICY IF EXISTS "Likes are viewable by signed-in users" ON public.likes;
DROP POLICY IF EXISTS "Comments are viewable by signed-in users" ON public.comments;
