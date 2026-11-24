-- ============================================================================
-- Allow the same Archive.org item to exist once per language edition.
--
-- Run this in the Supabase SQL editor, then set on the deployment:
--   SEO_BOOKS_UNIQUE_SCOPE=archive_lang
--
-- Without the env var the app keeps the legacy behaviour (one row per
-- archive_id, globally), which is safe but blocks adding the same title to
-- both the Arabic and the English edition.
--
-- The public pages are unaffected: every read is already scoped by `lang`
-- (see getSeoBooks / getSeoBookBySlug in src/lib/seo-data.ts), so adding the
-- column to the unique key cannot change what either edition displays.
-- ============================================================================

BEGIN;

-- 0) BACKUP FIRST. Keep this table until the new indexes are verified; drop it
--    with: DROP TABLE public.seo_books_backup_20261124;
CREATE TABLE IF NOT EXISTS public.seo_books_backup_20261124 AS
  SELECT * FROM public.seo_books;

-- 1) Legacy rows must have a language before it becomes part of a unique key.
UPDATE public.seo_books SET lang = 'ar' WHERE lang IS NULL;

-- 2) Inspect first: these must return zero rows before continuing.
-- SELECT archive_id, lang, count(*) FROM public.seo_books GROUP BY 1, 2 HAVING count(*) > 1;
-- SELECT slug,       lang, count(*) FROM public.seo_books GROUP BY 1, 2 HAVING count(*) > 1;

-- 3) Drop every existing unique constraint on the table (archive_id, slug, ...).
DO $$
DECLARE
  constraint_name record;
BEGIN
  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.seo_books'::regclass
      AND contype = 'u'
  LOOP
    EXECUTE format('ALTER TABLE public.seo_books DROP CONSTRAINT %I', constraint_name.conname);
  END LOOP;
END $$;

-- 4) Re-create them as per-language keys.
CREATE UNIQUE INDEX IF NOT EXISTS seo_books_archive_id_lang_key
  ON public.seo_books (archive_id, lang);

CREATE UNIQUE INDEX IF NOT EXISTS seo_books_slug_lang_key
  ON public.seo_books (slug, lang);

-- 5) Keep lookups by archive_id fast (used by the admin delete/verify paths).
CREATE INDEX IF NOT EXISTS idx_seo_books_archive_id
  ON public.seo_books (archive_id);

COMMIT;

-- 6) Verify after the commit: both queries must return exactly two rows, each
--    with the index definition showing (archive_id, lang) / (slug, lang).
-- SELECT indexname, indexdef FROM pg_indexes
--  WHERE tablename = 'seo_books' AND indexdef LIKE '%UNIQUE%';
--
-- Rollback (only if something looks wrong):
--   BEGIN;
--   DROP INDEX IF EXISTS public.seo_books_archive_id_lang_key;
--   DROP INDEX IF EXISTS public.seo_books_slug_lang_key;
--   ALTER TABLE public.seo_books ADD CONSTRAINT seo_books_archive_id_key UNIQUE (archive_id);
--   ALTER TABLE public.seo_books ADD CONSTRAINT seo_books_slug_key UNIQUE (slug);
--   COMMIT;
--   -- then unset SEO_BOOKS_UNIQUE_SCOPE on the deployment.
