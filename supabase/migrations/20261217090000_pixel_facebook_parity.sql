-- Facebook-parity features: post tools, polls, events, pages, marketplace, jobs,
-- fundraisers, albums, birthdays and richer profile details.

-- ── Posts ────────────────────────────────────────────────────────────────
ALTER TABLE public.posts ALTER COLUMN image_url DROP NOT NULL;
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS feeling TEXT CHECK (feeling IS NULL OR char_length(feeling) <= 60),
  ADD COLUMN IF NOT EXISTS location TEXT CHECK (location IS NULL OR char_length(location) <= 120),
  ADD COLUMN IF NOT EXISTS repost_of UUID REFERENCES public.posts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS poll_options TEXT[];
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_poll_options_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_poll_options_check
  CHECK (poll_options IS NULL OR (array_length(poll_options, 1) BETWEEN 2 AND 6));
CREATE INDEX IF NOT EXISTS posts_repost_of_idx ON public.posts(repost_of);
CREATE INDEX IF NOT EXISTS posts_user_pinned_idx ON public.posts(user_id, is_pinned);

CREATE TABLE IF NOT EXISTS public.poll_votes (
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_index INT NOT NULL CHECK (option_index BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Poll votes visible with the post" ON public.poll_votes FOR SELECT
  USING (public.can_view_post(post_id));
CREATE POLICY "Users vote once on visible polls" ON public.poll_votes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.can_view_post(post_id));
CREATE POLICY "Users can change their vote" ON public.poll_votes FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.can_view_post(post_id));
CREATE POLICY "Users can remove their vote" ON public.poll_votes FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ── Albums ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.albums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.album_posts (
  album_id UUID NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  PRIMARY KEY (album_id, post_id)
);
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Albums readable if owner profile is" ON public.albums FOR SELECT
  USING (public.can_view_profile(owner_id));
CREATE POLICY "Owners manage albums" ON public.albums FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Album posts follow post visibility" ON public.album_posts FOR SELECT
  USING (public.can_view_post(post_id));
CREATE POLICY "Owners add own posts to own albums" ON public.album_posts FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.albums a WHERE a.id = album_id AND a.owner_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid())
  );
CREATE POLICY "Owners remove album posts" ON public.album_posts FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.albums a WHERE a.id = album_id AND a.owner_id = auth.uid()));

-- ── Events ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  location TEXT NOT NULL DEFAULT '' CHECK (char_length(location) <= 200),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  privacy TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public', 'friends', 'private')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.event_rsvps (
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('going', 'interested', 'declined', 'invited')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS events_starts_idx ON public.events(starts_at);
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_rsvps ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_view_event(_event_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = _event_id
      AND NOT public.users_block_each_other(auth.uid(), e.host_id)
      AND (
        e.host_id = auth.uid()
        OR e.privacy = 'public'
        OR EXISTS (SELECT 1 FROM public.event_rsvps r WHERE r.event_id = e.id AND r.user_id = auth.uid())
        OR (e.privacy = 'friends' AND public.are_friends(auth.uid(), e.host_id))
      )
  );
$$;
REVOKE ALL ON FUNCTION public.can_view_event(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_event(UUID) TO anon, authenticated;

CREATE POLICY "Events visible per privacy" ON public.events FOR SELECT
  USING (host_id = auth.uid() OR public.can_view_event(id) OR (privacy = 'public' AND auth.uid() IS NULL));
CREATE POLICY "Users host their own events" ON public.events FOR INSERT TO authenticated
  WITH CHECK (host_id = auth.uid());
CREATE POLICY "Hosts edit events" ON public.events FOR UPDATE TO authenticated
  USING (host_id = auth.uid()) WITH CHECK (host_id = auth.uid());
CREATE POLICY "Hosts delete events" ON public.events FOR DELETE TO authenticated
  USING (host_id = auth.uid());
CREATE POLICY "RSVPs visible with the event" ON public.event_rsvps FOR SELECT
  USING (user_id = auth.uid() OR public.can_view_event(event_id));
CREATE POLICY "Users RSVP to visible events" ON public.event_rsvps FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND public.can_view_event(event_id) AND status <> 'invited')
    OR (status = 'invited' AND EXISTS (SELECT 1 FROM public.events e WHERE e.id = event_id AND e.host_id = auth.uid()))
  );
CREATE POLICY "Users change their RSVP" ON public.event_rsvps FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND status <> 'invited');
CREATE POLICY "Users or hosts remove RSVPs" ON public.event_rsvps FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.events e WHERE e.id = event_id AND e.host_id = auth.uid()));

-- ── Pages ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  category TEXT NOT NULL DEFAULT 'Business' CHECK (char_length(category) <= 40),
  about TEXT NOT NULL DEFAULT '' CHECK (char_length(about) <= 1000),
  website TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.page_followers (
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.page_admins (
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (page_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.page_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.page_post_views (
  id BIGSERIAL PRIMARY KEY,
  page_id UUID NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  viewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_post_views ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_page_admin(_page_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pages p WHERE p.id = _page_id AND p.owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.page_admins a WHERE a.page_id = _page_id AND a.user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.is_page_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_page_admin(UUID) TO authenticated;

CREATE POLICY "Pages are public" ON public.pages FOR SELECT USING (true);
CREATE POLICY "Users create pages" ON public.pages FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Admins edit pages" ON public.pages FOR UPDATE TO authenticated
  USING (public.is_page_admin(id)) WITH CHECK (public.is_page_admin(id));
CREATE POLICY "Owners delete pages" ON public.pages FOR DELETE TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "Followers are public" ON public.page_followers FOR SELECT USING (true);
CREATE POLICY "Users follow pages" ON public.page_followers FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users unfollow pages" ON public.page_followers FOR DELETE TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Admins are public" ON public.page_admins FOR SELECT USING (true);
CREATE POLICY "Owners add admins" ON public.page_admins FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.pages p WHERE p.id = page_id AND p.owner_id = auth.uid()));
CREATE POLICY "Owners remove admins" ON public.page_admins FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.pages p WHERE p.id = page_id AND p.owner_id = auth.uid()));
CREATE POLICY "Page posts are public" ON public.page_posts FOR SELECT USING (true);
CREATE POLICY "Admins publish page posts" ON public.page_posts FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid() AND public.is_page_admin(page_id));
CREATE POLICY "Admins delete page posts" ON public.page_posts FOR DELETE TO authenticated
  USING (public.is_page_admin(page_id));
CREATE POLICY "Anyone records a page view" ON public.page_post_views FOR INSERT TO authenticated
  WITH CHECK (viewer_id = auth.uid());
CREATE POLICY "Admins read page insights" ON public.page_post_views FOR SELECT TO authenticated
  USING (public.is_page_admin(page_id));

-- ── Marketplace ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'KES' CHECK (char_length(currency) = 3),
  category TEXT NOT NULL DEFAULT 'Other' CHECK (char_length(category) <= 40),
  location TEXT NOT NULL DEFAULT '' CHECK (char_length(location) <= 120),
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketplace_listings_created_idx ON public.marketplace_listings(created_at DESC);
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Listings are visible unless blocked" ON public.marketplace_listings FOR SELECT
  USING (auth.uid() IS NULL OR NOT public.users_block_each_other(auth.uid(), seller_id));
CREATE POLICY "Sellers create listings" ON public.marketplace_listings FOR INSERT TO authenticated WITH CHECK (seller_id = auth.uid());
CREATE POLICY "Sellers edit listings" ON public.marketplace_listings FOR UPDATE TO authenticated
  USING (seller_id = auth.uid()) WITH CHECK (seller_id = auth.uid());
CREATE POLICY "Sellers delete listings" ON public.marketplace_listings FOR DELETE TO authenticated USING (seller_id = auth.uid());

-- ── Jobs ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.job_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  company TEXT NOT NULL CHECK (char_length(company) BETWEEN 1 AND 120),
  location TEXT NOT NULL DEFAULT '' CHECK (char_length(location) <= 120),
  job_type TEXT NOT NULL DEFAULT 'Full-time' CHECK (char_length(job_type) <= 30),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  apply_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.job_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Jobs are public" ON public.job_listings FOR SELECT USING (true);
CREATE POLICY "Users post jobs" ON public.job_listings FOR INSERT TO authenticated WITH CHECK (poster_id = auth.uid());
CREATE POLICY "Posters edit jobs" ON public.job_listings FOR UPDATE TO authenticated
  USING (poster_id = auth.uid()) WITH CHECK (poster_id = auth.uid());
CREATE POLICY "Posters delete jobs" ON public.job_listings FOR DELETE TO authenticated USING (poster_id = auth.uid());

-- ── Fundraisers (pledges only; no money moves through PIXEL) ─────────────
CREATE TABLE IF NOT EXISTS public.fundraisers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  story TEXT NOT NULL DEFAULT '' CHECK (char_length(story) <= 5000),
  goal NUMERIC(12, 2) NOT NULL CHECK (goal > 0),
  currency TEXT NOT NULL DEFAULT 'KES' CHECK (char_length(currency) = 3),
  payment_info TEXT NOT NULL DEFAULT '' CHECK (char_length(payment_info) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.fundraiser_pledges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fundraiser_id UUID NOT NULL REFERENCES public.fundraisers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.fundraisers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fundraiser_pledges ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Fundraisers are public" ON public.fundraisers FOR SELECT USING (true);
CREATE POLICY "Users start fundraisers" ON public.fundraisers FOR INSERT TO authenticated WITH CHECK (organizer_id = auth.uid());
CREATE POLICY "Organizers edit fundraisers" ON public.fundraisers FOR UPDATE TO authenticated
  USING (organizer_id = auth.uid()) WITH CHECK (organizer_id = auth.uid());
CREATE POLICY "Organizers delete fundraisers" ON public.fundraisers FOR DELETE TO authenticated USING (organizer_id = auth.uid());
CREATE POLICY "Pledges are public" ON public.fundraiser_pledges FOR SELECT USING (true);
CREATE POLICY "Users pledge" ON public.fundraiser_pledges FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users withdraw pledges" ON public.fundraiser_pledges FOR DELETE TO authenticated USING (user_id = auth.uid());

-- ── Profile details & birthdays ──────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS birthday DATE,
  ADD COLUMN IF NOT EXISTS birthday_visibility TEXT NOT NULL DEFAULT 'friends' CHECK (birthday_visibility IN ('public', 'friends', 'hidden')),
  ADD COLUMN IF NOT EXISTS relationship_status TEXT CHECK (relationship_status IS NULL OR char_length(relationship_status) <= 40),
  ADD COLUMN IF NOT EXISTS hometown TEXT CHECK (hometown IS NULL OR char_length(hometown) <= 80);

CREATE OR REPLACE FUNCTION public.get_upcoming_birthdays(_days INT DEFAULT 30)
RETURNS TABLE (id UUID, username TEXT, full_name TEXT, avatar_url TEXT, birthday DATE, days_until INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT auth.uid() AS uid),
  cand AS (
    SELECT p.id, p.username, p.full_name, p.avatar_url, p.birthday,
      CASE
        WHEN make_date(EXTRACT(YEAR FROM current_date)::int, EXTRACT(MONTH FROM p.birthday)::int,
             LEAST(EXTRACT(DAY FROM p.birthday)::int, 28)) >= current_date
        THEN make_date(EXTRACT(YEAR FROM current_date)::int, EXTRACT(MONTH FROM p.birthday)::int, LEAST(EXTRACT(DAY FROM p.birthday)::int, 28))
        ELSE make_date(EXTRACT(YEAR FROM current_date)::int + 1, EXTRACT(MONTH FROM p.birthday)::int, LEAST(EXTRACT(DAY FROM p.birthday)::int, 28))
      END AS next_date
    FROM public.profiles p, me
    WHERE me.uid IS NOT NULL
      AND p.birthday IS NOT NULL
      AND p.id <> me.uid
      AND p.birthday_visibility <> 'hidden'
      AND NOT public.users_block_each_other(me.uid, p.id)
      AND (
        p.birthday_visibility = 'public'
        OR public.are_friends(me.uid, p.id)
      )
  )
  SELECT id, username, full_name, avatar_url, birthday, (next_date - current_date)::int
  FROM cand WHERE next_date - current_date <= GREATEST(_days, 1)
  ORDER BY next_date, username;
$$;
REVOKE ALL ON FUNCTION public.get_upcoming_birthdays(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_upcoming_birthdays(INT) TO authenticated;
