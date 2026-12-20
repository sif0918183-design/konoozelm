-- Monthly donation goal. Run once in the Supabase SQL editor.
alter table donation_settings
  add column if not exists monthly_goal numeric default 200,
  add column if not exists goal_currency text default 'USD',
  add column if not exists goal_note_ar text default '',
  add column if not exists goal_note_en text default '';

-- The donations table already carries amount/status/created_at. These two make
-- manual entries and the source of a payment visible in the admin log.
alter table donations
  add column if not exists source text default 'site',
  add column if not exists method text default 'crypto';

-- The summary endpoint sums verified donations for the current month, so this
-- index keeps that query cheap as the table grows.
create index if not exists donations_verified_created_at_idx
  on donations (status, created_at);
