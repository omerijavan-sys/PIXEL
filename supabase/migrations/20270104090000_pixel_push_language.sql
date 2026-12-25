-- The language PIXEL is set to on each device, so its notifications arrive in it.
-- The app sets it on its own rows; pixel-push reads it.
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'sw'));
