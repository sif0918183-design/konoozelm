-- Section counts in one round trip.
--
-- The admin dashboard and the daily sweep ask for the number of books in every
-- section. Reading `category_slug` for the whole catalogue and counting in the
-- Worker cost about 220 KB of Supabase egress per call, and the sweep calls it
-- before and after every section - the single largest source of egress on the
-- free plan. This function answers the same question in about a kilobyte.
--
-- Apply in the Supabase SQL editor. Until it runs, getCategoryBookCounts() falls
-- back to the row-by-row count and the site keeps working.

create or replace function public.category_book_counts(p_lang text default 'ar')
returns table (category_slug text, book_count bigint)
language sql
stable
as $$
  select coalesce(nullif(b.category_slug, ''), 'عام') as category_slug,
         count(*)::bigint as book_count
  from public.seo_books b
  where b.lang = p_lang
  group by 1;
$$;

grant execute on function public.category_book_counts(text) to anon, authenticated, service_role;
