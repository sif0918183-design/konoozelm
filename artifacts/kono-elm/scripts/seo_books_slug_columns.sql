-- Migration: slug columns written by saveSeoBook()
--
-- Every book inserted through the admin bulk API carries `new_slug` (and
-- `suffix` when the slug needed disambiguation), but a database created from the
-- earlier schema does not have either column. PostgREST then rejects the whole
-- insert with "Could not find the 'new_slug' column", which is how the very first
-- live automation run failed.
--
-- Both columns are nullable: rows written before this migration fall back to
-- `slug` in the app, and `suffix` is optional by design.

BEGIN;

ALTER TABLE public.seo_books ADD COLUMN IF NOT EXISTS new_slug TEXT;
ALTER TABLE public.seo_books ADD COLUMN IF NOT EXISTS suffix TEXT;

-- Lookups are `where new_slug = ?` and `where suffix = ?`, both per language.
-- Not UNIQUE on purpose: existing rows may already share a slug, and the app
-- resolves collisions with the deterministic suffix.
CREATE INDEX IF NOT EXISTS seo_books_lang_new_slug_idx ON public.seo_books (lang, new_slug);
CREATE INDEX IF NOT EXISTS seo_books_lang_suffix_idx ON public.seo_books (lang, suffix);

COMMIT;

-- PostgREST caches the schema; without a reload the new columns stay invisible
-- and the API keeps answering PGRST204. Either wait for the next reload or run:
--   NOTIFY pgrst, 'reload schema';
