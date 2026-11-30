-- supabase/migrations/20261129_create_home_popups.sql

-- 1. Create public.home_popups table
CREATE TABLE IF NOT EXISTS public.home_popups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  image_url text NOT NULL,
  alt_text text NOT NULL,
  link_url text,
  open_in_new_tab boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Partial unique index ensuring at most one active image popup
CREATE UNIQUE INDEX IF NOT EXISTS idx_home_popups_single_active
  ON public.home_popups (is_active)
  WHERE is_active = true;

-- 3. updated_at trigger
CREATE OR REPLACE FUNCTION public.set_home_popups_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_home_popups_updated_at ON public.home_popups;
CREATE TRIGGER trg_home_popups_updated_at
  BEFORE UPDATE ON public.home_popups
  FOR EACH ROW
  EXECUTE FUNCTION public.set_home_popups_updated_at();

-- 4. Mutual exclusivity triggers between public.home_popups and public.events (promo_modal)
CREATE OR REPLACE FUNCTION public.enforce_home_popup_exclusivity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active = true THEN
    UPDATE public.home_popups
      SET is_active = false
      WHERE is_active = true
        AND id IS DISTINCT FROM NEW.id;

    UPDATE public.events
      SET promo_modal = false
      WHERE promo_modal = true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_home_popups_enforce_exclusivity ON public.home_popups;
CREATE TRIGGER trg_home_popups_enforce_exclusivity
  BEFORE INSERT OR UPDATE OF is_active ON public.home_popups
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_home_popup_exclusivity();

CREATE OR REPLACE FUNCTION public.enforce_event_promo_exclusivity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.promo_modal = true THEN
    UPDATE public.home_popups
      SET is_active = false
      WHERE is_active = true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_events_enforce_promo_exclusivity ON public.events;
CREATE TRIGGER trg_events_enforce_promo_exclusivity
  BEFORE INSERT OR UPDATE OF promo_modal ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_event_promo_exclusivity();

-- 5. Row Level Security (RLS)
ALTER TABLE public.home_popups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view active home popups" ON public.home_popups;
DROP POLICY IF EXISTS "Admins and editors can view all home popups" ON public.home_popups;
DROP POLICY IF EXISTS "Admins and editors can insert home popups" ON public.home_popups;
DROP POLICY IF EXISTS "Admins and editors can update home popups" ON public.home_popups;
DROP POLICY IF EXISTS "Admins and editors can delete home popups" ON public.home_popups;

-- Public read access for active, non-expired popups
CREATE POLICY "Public can view active home popups"
  ON public.home_popups FOR SELECT
  TO public
  USING (
    is_active = true
    AND (expires_at IS NULL OR expires_at > now())
  );

-- Authenticated admin/editor full read access
CREATE POLICY "Admins and editors can view all home popups"
  ON public.home_popups FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

-- Authenticated admin/editor insert access
CREATE POLICY "Admins and editors can insert home popups"
  ON public.home_popups FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

-- Authenticated admin/editor update access
CREATE POLICY "Admins and editors can update home popups"
  ON public.home_popups FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );

-- Authenticated admin/editor delete access
CREATE POLICY "Admins and editors can delete home popups"
  ON public.home_popups FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
      AND LOWER(profiles.role) IN ('admin', 'editor')
    )
  );
