-- ============================================================================
-- Allow the same Archive.org item to exist once per language edition.
--
-- Two steps:
--   1) Run the "BEFORE" query below on its own and read the four numbers.
--   2) Run the whole file (the transaction).
--
-- What it changes in the data:
--   * copies the table to public.seo_books_backup_20261124 (a plain copy, locked
--     away from the anon/authenticated API roles);
--   * sets lang = 'ar' for rows that have no language at all. Those rows are
--     invisible in both editions today because every read filters on lang, so
--     this only makes them appear in the Arabic edition;
--   * replaces the single-column unique constraints with per-language ones;
--   * adds a plain index on archive_id.
-- No row is deleted and no slug, title, author, description, category,
-- archive_id or created_at value is touched.
--
-- If anything fails (for example duplicate rows inside one language), the whole
-- transaction rolls back and the table stays exactly as it was.
--
-- No environment variable is needed: src/lib/seo-data.ts upserts on
-- (archive_id, lang) and falls back to the legacy key on its own while this
-- migration has not been applied (it logs a warning when it falls back).
-- ============================================================================

-- BEFORE — run this statement on its own first.
SELECT
  (SELECT count(*) FROM public.seo_books) AS total_books,
  (SELECT count(*) FROM public.seo_books WHERE lang IS NULL) AS rows_without_lang,
  (SELECT count(*) FROM (
     SELECT 1 FROM public.seo_books GROUP BY archive_id, lang HAVING count(*) > 1
   ) AS d) AS duplicate_archive_per_lang,
  (SELECT count(*) FROM (
     SELECT 1 FROM public.seo_books GROUP BY slug, lang HAVING count(*) > 1
   ) AS d) AS duplicate_slug_per_lang;

BEGIN;

-- 0) BACKUP FIRST. Keep this table until the new indexes are verified; drop it
--    with: DROP TABLE public.seo_books_backup_20261124;
CREATE TABLE IF NOT EXISTS public.seo_books_backup_20261124 AS
  SELECT * FROM public.seo_books;

-- The backup holds a copy of the catalogue; keep the public API keys away from it.
ALTER TABLE public.seo_books_backup_20261124 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seo_books_backup_20261124 FROM anon, authenticated;

-- 1) Legacy rows need a language before it becomes part of a unique key.
UPDATE public.seo_books SET lang = 'ar' WHERE lang IS NULL;

-- 2) Drop every existing unique constraint on the table (archive_id, slug, ...).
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

-- 3) Re-create them as per-language keys.
CREATE UNIQUE INDEX IF NOT EXISTS seo_books_archive_id_lang_key
  ON public.seo_books (archive_id, lang);

CREATE UNIQUE INDEX IF NOT EXISTS seo_books_slug_lang_key
  ON public.seo_books (slug, lang);

-- 4) Keep lookups by archive_id fast (admin delete/verify paths).
CREATE INDEX IF NOT EXISTS idx_seo_books_archive_id
  ON public.seo_books (archive_id);

COMMIT;

-- AFTER — both queries must return exactly two rows, each index showing
-- (archive_id, lang) / (slug, lang).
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
