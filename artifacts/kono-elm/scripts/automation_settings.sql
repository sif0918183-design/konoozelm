-- ============================================================================
-- Automation on/off switch for the daily book pipeline.
--
-- The admin dashboard reads and writes this table; the GitHub Actions workflow
-- reads it through the admin API before it does anything, so switching it off
-- from the dashboard stops the automation without touching the repository.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.automation_settings (
  id integer PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  books_per_category integer NOT NULL DEFAULT 1,
  max_books_per_run integer NOT NULL DEFAULT 0,
  min_book_pages integer NOT NULL DEFAULT 5,
  last_run_at timestamptz,
  last_run_status text,
  last_run_summary jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text,
  CONSTRAINT automation_settings_singleton CHECK (id = 1),
  CONSTRAINT automation_settings_books_per_category_range CHECK (books_per_category BETWEEN 0 AND 50),
  CONSTRAINT automation_settings_max_books_per_run_range CHECK (max_books_per_run >= 0),
  CONSTRAINT automation_settings_min_book_pages_range CHECK (min_book_pages >= 0)
);

-- One row only; the automation starts disabled so it cannot surprise anyone.
INSERT INTO public.automation_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- The app talks to this table with the service role key. Keep it closed to the
-- public API roles and make sure the service role keeps its access even when the
-- project does not inherit Supabase's default privileges.
ALTER TABLE public.automation_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.automation_settings FROM anon, authenticated;
GRANT ALL ON public.automation_settings TO service_role;

COMMIT;

-- Verify:
-- SELECT * FROM public.automation_settings;
