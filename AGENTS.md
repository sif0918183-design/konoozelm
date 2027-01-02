## Donations: goal, prompt and manual entries

`donation_settings` (id 1) holds `monthly_goal`, `goal_currency` and two note
strings; `GET /api/donations/summary` sums `donations` rows with `status =
'verified'` for the current UTC month and returns goal, collected, remaining,
donor count and days left. Nothing is cached in the database, so a manual entry
from the admin counts the same as a site payment.

`DonationGoal` renders the progress card, `DonationPrompt` is the popup that
opens after 40 s of dwell or on the `huda:donation-trigger` event that the
download modal and the reader dispatch. Both open the same `DonationModal` as the
fixed button, which now carries the goal, a preset/custom amount and a
"sponsor the whole month" button that fills the remaining amount.

The hosted checkout cannot be told the amount, so clicking it records a pending
`donations` row through `/api/donations/intent`; only rows the admin verifies
count toward the goal. `POST /api/admin/donations` records money that arrived
elsewhere and writes it as verified.

`supabase/donation-goal.sql` adds the goal columns and the index behind the
monthly sum. Until it runs, the summary falls back to a 200 goal and the
settings save drops the goal fields instead of failing.

Stored pages keep the markup they were rendered with, so a layout change such as
this one only reaches them when they are rendered again: `PRERENDER_REFRESH=<n>`
re-renders that many already-stored pages, and the daily job uses 150.

# AGENTS.md

Working notes for agents in this repository. Keep it short and factual.

## Ads: one native zone, many slots

`src/lib/ads.ts` holds the Adsterra native banner config (zone key + script
URL). A native zone renders into `#container-<key>` and the script fills one
container per document, so **one zone shows one ad at a time** no matter how
many slots the page declares. Eight zones ship in that file, in priority order
(the first one feeds the most important slot). Zones need not share a host —
the last two come from `bicea.org` and `bellnewyork.org` — so `adHosts` lists
every origin and the download dialog preconnects to all of them. Replacing a
zone is a one-line edit of its `key`/`src` pair; a zone the network retires
must be swapped out, or it keeps holding a slot that never paints.
`NEXT_PUBLIC_ADSTERRA_NATIVE_ZONES` (`[{"key":"…","src":"…"}]` or
`key|src,key|src`) replaces the shipped list; add a zone there for a quick test,
but put it in `ads.ts` to survive a deploy, which rewrites `plain_text` vars.

- `AdSlot` (`src/components/ads/AdSlot.tsx`) is the only placement component.
  Props: `slot` (unique id), `priority`, `variant`, optional `title`,
  `showLabel`, `overlay`, `maxPerRow`. It renders nothing on the server, so
  stored R2 pages carry no ad markup and the client adds it after hydration.
  A slot holds a **row** of up to `maxPerRow` ads (3 on a desktop, 2 on a
  tablet, always 1 on a phone) when the page has zones to spare.
- `src/lib/ad-slots.ts` shares the zones out: one zone per slot per pass, in
  priority order, so six zones reach six rows instead of filling the first
  two. A zone that painted an ad a reader can see never moves; one that is
  off-screen or not painted yet may be handed to a slot that needs it more,
  and a dialog (`overlay`) may take any zone because it covers the page. When
  a slot unmounts its zones are re-offered and the script runs again for the
  new containers — that is how the page ad comes back after the dialog closes.
- The script is injected only once the slot is within 800 px of the viewport,
  then 250 ms later so the mount burst settles first, and the intersection is
  re-measured after 400 ms because a page whose books arrive late reports every
  slot near the top for a moment. An ad below the fold therefore costs nothing
  until the reader scrolls, which keeps LCP and TBT clean; the empty-state
  timeout runs from the injection, not from mount. An empty slot (ad blocker,
  unsold zone) hides itself ten seconds after its script ran instead of leaving
  a framed hole.
- Slots per page, with priority and the ceiling the page is allowed to reach:
  - home `home-top` (85, above "أحدث الكتب المضافة"), `home-islamic` (80,
    above the Islamic library), `home-general` (75, above the general
    library), one row ad after the twelfth cover of the featured or search
    grid (74) and `home-bottom` (60, above the footer) — five at most;
  - sections `section-top` (85), rows after the twelfth and twenty-fourth
    book (74/73) and `section-bottom` (65) — four at most. The grid interval
    is `% 12` in four files (both home pages, both section pages); keep them
    in step, since the catalogue expects the same rhythm everywhere;
  - book `book-inline` (90, below the description), `book-faq` (72, above the
    questions), `book-sidebar` (65), `book-related-top` (50, above the related
    books), `book-related` (45) and `book-footer` (35, above the footer) — six
    at most, one zone each while the catalogue has six;
  - download dialog `download-modal` (900, its own "إعلانات راعية" heading);
    reader `reader-interstitial` (1000) and `reader-inline` (20, `maxPerRow`
    1); static pages `static-top` (40) and `static-bottom` (20), one ad each.
  With eight zones the rows that matter get two ads each (home 2/2/2/1/1,
  book 2/2/1/1/1/1); a desk row can hold three only when the page has fewer
  rows than zones, which is why more zones — not more slots — is how the ad
  density grows.
  Raise a ceiling by moving a grid cap (`index < 10`) or a priority, not by
  adding another `<AdSlot>`: past the zone count the extra slots stay empty.
- `ReaderAdOverlay` covers the reader for `NEXT_PUBLIC_READER_AD_SECONDS` (6)
  on open with a countdown and a skip button after two seconds, then closes
  itself; `sessionStorage` suppresses it for 90 s. It stays mounted across the
  loading → ready swap, because remounting would re-register the slot and the
  script would never fill the new container.
- A zone that answers with nothing gets one more script run after six
  seconds, but only for the containers that are still empty, so a zone that
  painted is never asked twice. A slot hides itself ten seconds after its
  script ran when it is on screen, twenty-five seconds when it is not — a gap
  nobody can see may wait for the ad that arrives late.
- `NEXT_PUBLIC_ADS_ENABLED=false` disables every placement (useful for
  Lighthouse runs). `adHosts` preconnects every ad origin from the download
  dialog.
- `window.__hudaAds` in the browser console reports what the code did on that
  device: `__hudaAds.summary()` counts the containers the page holds, how many
  the network filled and how many slots are on screen; `__hudaAds.slots` shows
  each zone, whether its script ran and whether it painted. It is the only way
  to tell "the page did not ask" from "Adsterra had nothing to give", because a
  request from a datacenter IP is answered with an empty body.
- These components only run in the browser, so a change to them needs a
  prerender refresh (`refresh=9500` on the next deploy) like any other UI
  change, otherwise the stored pages keep the old bundle.

## Layout

- `artifacts/kono-elm` — the Next.js 14 App Router app (Arabic + English editions
  of the library). All work below happens inside this folder.
- Admin UI: `src/app/admin`. Admin API: `src/app/api/admin/**`.
- Data access for the public site: `src/lib/seo-data.ts` (every query is scoped
  by `lang`, ar is the default).

## Commands

`pnpm` is not on `PATH` in the dev container; use the local binary:

```bash
cd artifacts/kono-elm
/tmp/pnpm/node_modules/.bin/pnpm exec tsc -p tsconfig.json --noEmit
/tmp/pnpm/node_modules/.bin/pnpm exec next build
/tmp/pnpm/node_modules/.bin/pnpm exec tsx scripts/<file>.ts
```

Package scripts: `test:gates`, `test:fallback`, `test:keys`, `test:security`,
`test:automation`, `auto:add`.

Note: `tsconfig` targets ES5, so do not iterate `Map`/`Set` with `for...of`
use `.forEach` or `Array.from`. `scripts/*.ts` compile as CJS: no top-level
`await` (wrap in `async function main()`).

## Admin authentication (`src/lib/*`)

- `session-format.ts` — pure token format `v1.<expiresAtMs>.<nonce>.<hmac256>`,
  imported by both the Node runtime and the Edge middleware. Keep it dependency
  free.
- `session.ts` — signing/verification with `node:crypto` (route handlers).
- `middleware.ts` — verifies the same token with Web Crypto (Edge runtime).
- `rate-limit.ts` — in-memory login throttle (per serverless instance).
- `admin-auth.ts` — `checkAuth()` used by every admin API route.
- Env: `ADMIN_PASSWORD` (required), `ADMIN_SESSION_SECRET` (optional HMAC key),
  `ADMIN_SESSION_TTL_HOURS` (24), `ADMIN_AUTH_MAX_FAILURES` (5),
  `ADMIN_AUTH_WINDOW_MS`, `ADMIN_AUTH_BLOCK_MS`.

## AI crawlers pay, search engines do not (`src/lib/ai-gate.ts`)

`worker.ts` calls `aiGate()` before it renders, serves a stored page or proxies a
cover, so the block lands on every route rather than on the page component.
`robots.ts` keeps the same list as a request; the gate is the enforcement.

- `classifyVisitor()` sorts a user agent into `search` (Googlebot, Bingbot and
  the other engines, with `applebot` and `googleother`), `user-fetch`
  (ChatGPT-User, Perplexity-User, Claude-Web — a person asked for that page),
  `ai` (GPTBot, ClaudeBot, CCBot, Bytespider, PerplexityBot, Amazonbot,
  Meta-ExternalAgent and the rest) and `browser`.
- A refused request answers **402** with JSON that carries the price, the wallet,
  the USDC contract on Base and the claim URL, plus
  `Link: </ai-license>; rel="payment"`. Nothing has to be guessed by an agent.
- `AI_GATE_ALLOW_USER_FETCH=1` lets the `user-fetch` class through. It is off by
  default because the request was to admit Google and Bing only; turning it on
  keeps the library visible inside ChatGPT and Perplexity answers.
- The licence is `v1.<expiresAtMs>.<nonce>.<hmac>`, signed with
  `AI_LICENSE_SECRET` and verified with Web Crypto in the Worker. No KV read, so
  a licensed request costs the same as an unlicensed one. It travels in
  `x-ai-license` or `?ai_key=`.
- `/api/ai-license/request` quotes the price; `/api/ai-license/claim` takes
  `{"txHash":"0x…"}`, reads the Base transaction through `eth_getTransactionReceipt`
  and `eth_getBlockByNumber` (`src/lib/base-payment.ts`) and mints the key. Only
  an ERC-20 `Transfer` of the USDC contract to the wallet counts — a plain ETH
  transfer to the same address is not a payment.
- The nonce is derived from the transaction hash, so a replayed claim returns the
  same key instead of a second one, and nothing has to be stored to prevent it.
  The key expires at payment time plus `AI_LICENSE_DAYS`, so a crawler that stops
  paying stops reading.
- Env: `AI_LICENSE_SECRET` (required, else the claim route answers 503),
  `AI_LICENSE_WALLET` (default `0x988d2684ab66206324e35c032558d6d9bd938fbc`),
  `AI_LICENSE_PRICE_USD` (30), `AI_LICENSE_DAYS` (30), `BASE_RPC_URL`
  (`https://mainnet.base.org`).
- `scripts/test-ai-license.ts` (`pnpm test:ai-license`) covers the classifier,
  the licence round trip, tampering, expiry, the transfer log filter and
  `verifyUsdcPayment` against a fake RPC.
- Limits worth stating plainly: a UA is self-declared, so a crawler that claims
  to be Googlebot is admitted; Cloudflare's own bot verification (or Pay Per
  Crawl / x402 on a paid plan) is the only way past that. And a gate cannot make
  a crawler pay — it can only refuse the ones that do not.

## Supabase egress is a budget too (5 GB on the free plan)

The project went to 8.33 GB of egress in one cycle without a single extra
visitor, because the app asked for columns it never rendered.

- `CARD_COLUMNS` in `src/lib/seo-data.ts` is the whole list a book card needs.
  Every multi-row query uses it: a section grid (60 rows), the related-books
  block (98 rows per book page), an author page (200 rows) and the home rail.
  `select('*')` there pulled `description` - kilobytes of Arabic per row - into
  a Worker that rendered one page.
- The book page still reads one full row (`description` is its body text) and
  the admin list still needs it; everything else does not.
- The hot readers are wrapped in `React.cache`, so `generateMetadata` and the
  page share one query per render instead of running it twice.
- `getCategoryBookCounts()` was the largest single source: the sweep asks before
  and after every section, and the old count read the whole catalogue one
  `category_slug` column at a time (~350 KB a call, hundreds of calls a day).
  It now calls `category_book_counts()` (one request, about a kilobyte), caches
  for 60 s and only falls back to the row-by-row count when the function is
  missing. `supabase/category-counts.sql` creates it - apply it in the SQL
  editor, otherwise the fallback keeps the old cost.
- The sitemap (`revalidate = 21600`) already selects four columns; keep it that
  way, it walks 17k rows twice a day.

## Book gates (`src/lib/book-gates.ts`)

- `evaluateLanguage()` — rejects metadata/title languages that do not match the
  edition (whole-token matching, so "Bengali" never matches "eng").
- `isCompleteCopy()` — lenient by default: rejects only explicit "incomplete"
  labels, `imagecount <= 0`, items with no downloadable file, and scans below
  `MIN_BOOK_PAGES` (default 5, `0` disables). Title heuristics (juz'/volume/
  surah) only apply with `BOOK_COMPLETENESS=strict`.
- Reused by the suggest API, the bulk API and the automation script, so a rule
  change lands in one place.

## Groq keys (`src/lib/groq-keys.ts`)

The three production keys are Worker secrets: `GROQ_API_KEY_1`,
`GROQ_API_KEY_2`, `GROQ_API_KEY_3`. Nothing key-shaped belongs in the source;
the values were once hard-coded here and that copy is in the git history, so
those three keys must stay revoked in the Groq console. Requests use the active
key; a failing key is parked for a cooldown and the next key takes over, wrapping
back to the first after the last (`key 1 → 2 → 3 → 1`). 429 uses the TPM delay
reported by Groq, 401/403 parks the key for an hour, other errors for 15s. When
every key is cooling down longer than `GROQ_MAX_COOLDOWN_WAIT_MS` (60s) the call
gives up and the OpenAI / fallback path takes over.

- The preview worker has no Supabase anon key in `wrangler.preview.jsonc`; put it
  in `.dev.vars` locally or `wrangler secret put NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- `GROQ_API_KEYS="k1,k2,k3"` overrides the numbered secrets at runtime (tests set
  it so they never touch the real keys). `GROQ_API_KEY` alone still works as a
  fallback.
- `redactGroqKeys()` strips key material from logs/errors; logs name the index
  (`key 2/3`) only.

## Automation (`scripts/auto-add-books.ts`)

Wraps the admin API (login → categories → suggest → bulk) for every section.

```bash
ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --once --dry-run
ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --once
```

- Key env: `BASE_URL`, `BOOKS_PER_CATEGORY` (default 1; the workflow pins 3),
  `MAX_BOOKS_PER_RUN` (0 = unlimited; the workflow pins 60), `BOOK_COMPLETENESS`
  (`strict` in the workflow: rejects juz'/volume titles), `MIN_BOOK_PAGES`
  (20 in the workflow), `BATCH_SIZE`, `MAX_SEARCH_PAGES`,
  `EXHAUST_AFTER_EMPTY_SCANS`, `RUN_AT_UTC`, `ALLOW_CROSS_LANGUAGE_DUPLICATES`,
  `ALLOW_SECTION_MOVE`, `ALLOW_FALLBACK_CONTENT`. An env value wins over the
  dashboard field of the same name.
- Runtime files (git-ignored, in `.automation/`): `state.json`,
  `logs/<day>.log`, `reports/<day>.md`, and the `STOP` kill switch.
- Per-day `state.json` tracks the sections finished today. Cross-day progress
  lives in the dashboard row (`automation_settings.last_run_summary.cursor`,
  read/written through `PATCH /api/admin/automation`): the sweep starts at that
  section, advances after every section and wraps to the first one, so a sweep
  that a cap or the job timeout cuts short continues instead of restarting.
  The cursor needs a deployment that ships `updateAutomationCursor`; an older
  build drops the field and the script logs one warning.
- The admin dashboard switch wins: the script reads
  `GET /api/admin/automation` after login and does nothing while it is off, and
  re-reads it every `AUTOMATION_CHECK_INTERVAL_MS` (15s) so turning it off stops
  a running sweep before the next write. It posts the outcome back with `POST`
  (completed / stopped / failed / disabled) for the dashboard's "last run" card.
  If the switch cannot be read at all (old deployment, network) the run refuses
  to start; `SKIP_DASHBOARD_SWITCH=true` is the deliberate override for manual
  runs.
- The job timeout is 60 minutes and a killed job never reports, which leaves
  the dashboard's "last run" hours old while books keep arriving. The sweep
  therefore stops itself at `RUN_BUDGET_MINUTES` (default 45, status `stopped`)
  and posts an `in progress` report at every section boundary.
- Daily runner: `.github/workflows/auto-add-books.yml` (03:15 UTC, manual
  `workflow_dispatch` too). It only needs the `ADMIN_PASSWORD` secret; the
  switch, the caps and the settings come from the dashboard.

### Counts and gates

- `getCategoryBookCounts` pages through `seo_books` 1000 rows at a time: PostgREST
  caps a response at 1000 rows and both editions are past it, so a single query
  made every later section report zero (in the dashboard and in the sweep's own
  "expected +N, database reports +0" check).
- `BOOK_COMPLETENESS=strict` rejects a title that marks one volume: `جـ 07`,
  a trailing `(٩)`, `الجزء_الاول`, `Vol. 3`, `part 2`, and so on. Titles that
  announce a complete set (`كامل`, `المجموعة الكاملة`, `complete`) pass first.

### General library sections

Both editions carry eighteen general sections alongside the Islamic ones, so
`src/lib/category-queries.ts` is the file that decides whether they fill:

- A new section must be listed in `GENERAL_SECTIONS`. Without it the Islamic
  topic gate runs and rejects every real medicine or engineering book.
- Every section needs `SECTION_QUERIES` (3-5 archive.org terms) and a
  `SECTION_REQUIREMENTS` pattern, because a general section has no topic gate of
  its own — an unguarded query fills the section with whatever matched.
- The eighteen English slugs are in `TITLE_ONLY_SECTIONS`: their pools run to
  six figures and subject tags are noise ("Human-animal relationships --
  Psychological aspects" put a memoir in Psychology), so only title and author
  are tested.
- `SECTION_EXCLUSIONS` rejects fiction markers (`FICTION`), court opinions and
  government reports (`NOT_A_BOOK`), and per-section false friends such as
  الطباعة for الطب or إسلامي in the general history section.
- Arabic title syntax is a real constraint: a bare `نحو` is the preposition, so
  the grammar section matches `النحو` and `علم النحو` only.

## Ads: an impression is a zone that painted (`src/lib/ad-slots.ts`)

- Adsterra's native banner script fills **one** container per zone, so the site
  hands one zone to each slot and 8 zones mean at most 8 ads a page. A page
  declaring twenty slots does not produce twenty impressions.
- A slot requests nothing until it is within 800px of the viewport, and an
  empty slot hides after 10 s (25 s off-screen). Both are deliberate: fetching
  an ad nobody can see costs LCP and no one sees the creative.
- An impression is only recorded when a zone actually paints. Unsold zones,
  a country with no campaign, an ad blocker and a non-JS visitor all produce
  page views with zero impressions, which is why the Adsterra country table
  lists countries with visits and 0 impressions.
- `?adsdebug=1` (or `__hudaAds.summary()` in the console) prints slots,
  containers, filled and visible on the page itself. Use it before changing a
  placement: it separates "the slot never asked" from "the zone answered
  nothing".
- Direct requests to a zone URL answer 403 without a browser session; that is
  their filter, not proof that the zone is broken. Judge fill from the browser.
- **Social Bar** (`src/app/layout.tsx`) is the second format: no container, one
  script per document, shipped as a plain tag before `</body>` exactly as the
  vendor documents it. It was injected by `SocialBar.tsx` after hydration and
  the network answered that request with an empty 403, which is why the bar
  never appeared; the component now only covers pages stored before the tag
  existed. It loads on `/admin` and `/reader` too. `NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SRC`
  replaces the bundled zone.
- **HilltopAds** (`src/lib/ads.ts`, `hilltopZones`) is the third provider and
  exists because Adsterra sells three zones of eight on a good day, leaving the
  rest of the page blank. When a slot's Adsterra zones are still unpainted at
  the empty timeout, the slot pastes one HilltopAds snippet into itself instead
  of hiding, up to `NEXT_PUBLIC_HILLTOP_PER_PAGE` (3) a page. Their snippet has
  to run inline inside the slot: the loader inserts itself before
  `document.currentScript`, so an appended external script loses the position.
  Their format (banner, in-page push, popunder, video) is chosen in their panel,
  not in the code, which is why the per-page cap exists.
- A slot counts as filled only when a child is at least 20px tall. Adsterra
  answers an unsold zone with a zero-height frame, and counting that frame kept
  an empty box on the page.
- Native slots ask for an ad within `AD_PREFETCH_MARGIN_PX` (1200px) of the
  viewport. It was 800; one more block is requested per long page at a small
  LCP cost. Raising it further buys slots most readers never scroll to.

## Cloudflare cache budget

The incremental cache lives in R2 (`konoozelm-cache`, binding
`NEXT_INC_CACHE_R2_BUCKET`), not in Workers KV. KV on the free tier allows
1,000 writes a day and every ISR re-render is one write; with 84 sections and a
few hundred new books a day the account crossed that cap and Cloudflare started
answering 429. R2 allows a million writes a month.

- Do not move the cache back to KV without a plan change: the write rate is
  driven by how many pages get rendered, which grows with the library.
- KV is still bound (`NEXT_INC_CACHE_KV`) but only `worker.ts` uses it, for the
  cron tick and dispatch bookkeeping: a couple of operations per run.
- `revalidatePath` is a no-op here: `open-next.config.ts` configures no tag
  cache, so the calls in the admin routes do nothing and freshness comes from
  the page windows alone (30 min for home and sections, 1 day for books).
- Each deploy changes the build id in the cache key, so the first visit to every
  page after a deploy is a re-render. That is fine on R2, it was not on KV.
- Nothing in the framework deletes the previous build's tree, so storage grows by
  a gigabyte or two per deploy. `artifacts/konoozelm-cron` prunes it every two
  hours: it keeps the newest `incremental-cache/<buildId>/` and anything written
  in the last thirty minutes, and deletes the rest (LIST is a Class A operation,
  DELETE is free). Storage sat at 4.7 GB with eight build trees before this
  existed; 1.8 GB after. `/prune?token=<CRON_DEBUG_TOKEN>` runs it by hand.

## Actions minutes budget

The sweep is the only thing here that costs CI minutes: 21 books take about
twelve minutes including checkout and install, and a tick costs at least one
billed minute even when it exits early. The account gets 2,000 minutes a month,
and twelve runs a day is roughly 4,300 of them.

- `GAP_MINUTES` in `artifacts/konoozelm-cron/wrangler.jsonc` is the cadence and
  the only schedule: 1440 is one run a day, 600 is 2.4 a day, 360 is four a day.
  The site worker carries no cron trigger on purpose; two dispatchers with two
  gaps meant a dispatch every two hours that the workflow gate then threw away,
  one billed minute at a time.
- The workflow's first step reads `/api/automation/state` with curl before it
  installs anything, so an early tick costs seconds instead of minutes.
- `timeout-minutes` is 60. It was 350, which let one stuck run eat a month.
- Standard runners bill nothing for a public repository. That is the only way to
  keep twelve runs a day for free; the tracked files hold no credentials beyond
  the Supabase anon key, which every browser already receives.

## Deploying the worker

```bash
cd artifacts/kono-elm
pnpm run build:worker   # writes .open-next/worker.js
npx wrangler deploy     # wrangler.jsonc: main=worker.ts, R2, KV, cron trigger
```

`wrangler.jsonc` is the only config that carries the bindings and the cron
trigger. A deploy made any other way (uploading `.open-next/worker.js` on its
own, or with a stale local config) produces a worker with no
`NEXT_INC_CACHE_R2_BUCKET`, no `NEXT_INC_CACHE_KV` and no `/__cron` route. Every
page then re-renders on each request, CPU climbs until Cloudflare answers 503,
and the cron stops dispatching without saying so. After a deploy, check that the
version lists both cache bindings and that
`https://hudalibrary.com/__cron/status?token=<CRON_DEBUG_TOKEN>` returns text
rather than the Next 404 page.

## Database

- `scripts/automation_settings.sql` creates the dashboard switch table
  (`automation_settings`, one row, `enabled` defaults to false).
- `scripts/fix_seo_books_unique_lang.sql` must be applied (Supabase SQL editor)
  before the same Archive.org item can live in both editions. It backs the table
  up first. No env var is required: `saveSeoBook` upserts on `(archive_id, lang)`
  and falls back to the legacy `archive_id` key with a warning if the migration
  is missing (`SEO_BOOKS_UNIQUE_SCOPE=archive_id` forces the legacy key).

## Gotchas

- `react.cache` only exists inside Next, so `src/lib/archive-api.ts` falls back
  to the uncached function when imported from plain Node (scripts/tests).
- Very long `cat > file <<'EOF'` heredocs can be truncated by the terminal
  tool; prefer the file editor for files over ~200 lines.
- `wrangler deploy` replaces every `plain_text` var with what `wrangler.jsonc`
  declares, so dashboard-set vars (the Supabase anon key was one) vanish and the
  site loses its database routes. Keep runtime config in `wrangler secret put`
  (secrets survive a deploy) or declare it in `wrangler.jsonc`.
- `/api/admin/suggest` runs the gates over every archive.org row inside a
  Worker: asking for thousands of rows returns `error code: 1102` (exceeded
  resources) on a share of requests. Keep `rows` near 60 and descriptions
  clipped; `scripts/auto-add-books.ts` retries a 503 five times and skips a
  section instead of aborting the sweep.
- GitHub Actions never fires `schedule` events for this repository (zero
  scheduled runs across two cron workflows, and a `*/15` probe stayed silent for
  three slots). The daily sweep is therefore dispatched by the Cloudflare cron
  in `artifacts/kono-elm/worker.ts`, which reads `automation_settings` from
  Supabase and posts `repository_dispatch: daily-sweep`; the workflow still runs
  `--skip-if-ran-today` so a late or duplicate dispatch does nothing.
- A Worker cannot fetch its own hostname (`hudalibrary.com` and the
  `workers.dev` host both loop back and time out with 522), so anything the
  cron needs has to come from Supabase, KV or another origin.
- Cloudflare only runs the cron when `scheduled` sits on the **default export
  object**; a named `scheduled` export alone logs "Handler does not export a
  scheduled() function".
- `npx wrangler deploy` sometimes uploads the stale `.open-next/worker.js`
  instead of `main: worker.ts`. Always re-check after deploying:
  `curl -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" .../workers/scripts/konoozelm-huda | grep -c __cron`
  (must be > 0) or call `/__cron/status?token=$CRON_DEBUG_TOKEN`.

## UI preview environment (sandbox)

- `$HOME` and `/tmp` are wiped between sandbox sessions; `/workspace` survives.
  Keep helper binaries there, e.g. `PATH="/workspace/.tools/bin:$PATH"` with a
  `pnpm` shim (`exec npx --yes pnpm@9 "$@"`), because `pnpm` is not installed
  globally and `@opennextjs/cloudflare` shells out to `pnpm build`.
- Preview build (Arabic + English UI work happens on branch `ui-refresh`):
  `NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... NODE_ENV=production npx opennextjs-cloudflare build --dangerouslyUseUnsupportedNextVersion`
  then `npx wrangler deploy --config wrangler.preview.jsonc` (worker
  `konoozelm-preview`, its own KV) → https://konoozelm-preview.mosabkry.workers.dev.
- Book grids use `BookCard` with a vertical cover (`aspect-[3/4]`); the compact
  variant (book page sidebar) must not inherit `h-full`, otherwise it stretches
  to the `<aside>` height and pushes the buttons out of view.
- `public/favicon.png`, `icon.png` and `apple-icon.png` were 950 KB each; they
  were re-encoded at 64/512/180 px. Keep them small — the browser fetches the
  favicon on every cold visit.

## Performance budget (hudallibrary mobile, Lighthouse)

- Section pages render **60 books per page** with `?page=N`. Rendering a whole
  section produced ~1 MB of HTML and 5,000 DOM nodes (score 44, TBT 2.2 s); the
  paged version scores 73 with 340 ms TBT. Because the page reads `searchParams`
  it must declare `dynamic = 'force-dynamic'` — without it Next prerenders the
  route and the request 500s at runtime.
- Book covers are served from `/cover/<archiveId>` (worker route, edge-cached a
  year). archive.org is HTTP/1.1 only, so a grid of twelve covers queued six at a
  time behind separate TLS handshakes.
- Fonts: Tajawal 400/700/800 carries the interface, Amiri 400 for display,
  Inter on demand. Four families and eleven preloads were 385 KB.
- Do not re-add `icon.png` to `metadata.icons`: the manifest owns it, and listing
  it as a favicon made every load fetch 56 KB.

## The Worker runs on the Free plan: 10 ms of CPU per request

That ceiling, not the code, decides what renders. A book page used to parse the
archive.org metadata document twice (details + PDF list); the second parse pushed
the render past the budget and the Worker answered **503 (Cloudflare 1102)**.
Roughly one book page in six failed that way, which is why Search Console reports
6,000 "Discovered - not indexed" and the indexed count was falling.

- One parse per request (`fetchMetadata` in `src/lib/archive-api.ts`).
- No LLM call inside a page render; descriptions come from the automation
  (`ON_DEMAND_AI=1` re-enables the old behaviour for debugging).
- `htmlCache` in `worker.ts` serves finished HTML from the edge for five minutes,
  which keeps repeat crawls off the CPU budget (TTFB 950 ms → 170 ms).
- `limits.cpu_ms` cannot be set: the API rejects it on the Free plan. Upgrading
  to Workers Paid removes the ceiling and the remaining 503s.

## Book metadata lives in R2, not in the render path

`/book-meta/<archiveId>` (worker route) serves a two-kilobyte object with the
fields a book page renders: title, author, language, subjects, page count, OCR
link and the PDF list. `scripts/backfill-metadata.ts` fills it from GitHub
Actions (free CPU) through `POST /book-meta/<id>`, 200 books per sweep, resuming
from a cursor the Worker keeps in KV. The page reads the object through
`getStoredBookMeta()` and falls back to the live archive.org document when it is
missing.

Measured on the same book: **17 ms CPU / 28 ms wall** with the stored object,
**73 ms CPU / 3.3 s wall** without it.

Supabase is deliberately not used for this: no schema change was possible from
the app, and keeping the blobs out of `seo_books` keeps the 500 MB free tier
untouched. Never add these blobs to a `select('*')` list query.

`worker.ts` is excluded from `tsconfig.json`, so `tsc --noEmit` never sees it and
a syntax error there passes every local check while `wrangler deploy` refuses to
bundle it. Run `npx wrangler deploy --dry-run` before pushing any change to the
Worker; it bundles with esbuild and prints the upload size.

Workflow YAML must be checked with a loader that rejects duplicate keys:
PyYAML keeps the last value silently, so `if:` written twice in one step passes
a naive parse and GitHub rejects the whole file with "Invalid workflow file".

## How to check the prerender state without Actions access

The job writes `prerender/last-run.json` to R2 and the Worker exposes it, so a
run can be reviewed from a shell:

```
TOKEN=<ADMIN_PASSWORD>
curl -s -H "x-admin-token: $TOKEN" "https://hudalibrary.com/__meta/prerender?key=prerender%2Flast-run.json"
curl -s -H "x-admin-token: $TOKEN" "https://hudalibrary.com/__meta/prerender?prefix=prerender/author/"
```

`GET ?prefix=` lists keys a thousand at a time, so counting the whole store means
paging through the cursor; a single request that lists everything exceeds the CPU
budget and answers 1102.

Current coverage: 8,781 stored responses — 8,672 book pages, 27 author pages, the
Arabic and English category pages, both home pages and the sitemap. A request
served from R2 carries `x-huda-source: r2`. Pages are stored as rendered and the
edge compresses them on the way out; storing them compressed reached crawlers as
binary.

## Book pages are prerendered in Actions and served from R2

A cold book page costs about **54 ms of CPU**. The Workers free plan allows
**10 ms per request**, so Cloudflare kills the render and answers `503` with
`error code: 1102`. That is the whole explanation for the intermittent 503s:
a cached page never renders and always answers 200; a cold one usually dies.
Retries sometimes pass only because the cost hovers around the limit.

Warming the edge cache by requesting the page cannot work on this plan, because
the warm request is the render that fails. The page has to be rendered where no
CPU budget applies:

- `.github/workflows/prerender-books.yml` runs daily, builds Next, serves it on
  `127.0.0.1:3000`, and runs `scripts/prerender-books.ts`.
- The script reads the catalogue in three columns (`lang, slug, new_slug`), lists
  what R2 already holds through `GET /__meta/prerender`, and renders only the
  missing pages. A daily run after the first pass is minutes and a couple of
  megabytes of egress.
- Finished HTML is posted to `POST /__meta/prerender?key=…` (admin token) and
  stored under `prerender/<lang>/<slug>.html`.
- `worker.ts` serves that object before any render, so a request costs one R2
  read and the CPU budget stops mattering. Missing objects fall back to the
  normal render path.
- The listing pages (home, sections, sitemap, authors) are re-rendered on every
  run, not left to the random refresh slice: a book added today is invisible in
  its section until that section is rendered again, and the slice covers each
  page about once every two months.
- A section past sixty books lives at `?page=N`, and the store keys it as
  `<slug>-p<N>.html`; without the page in the key every page number answered
  with page one.
- A deploy ships new chunk names, and every stored page still names the old
  ones, so the browser keeps running the previous JavaScript on fresh HTML.
  The job used to run on a push that touched `artifacts/kono-elm/src`,
  `worker.ts` or the Next config with `refresh=9500` — a full re-render — and
  that cost 9,500 Worker requests and the bulk of the Supabase egress on every
  deploy: ten such runs in a week took the project to 9.49 GB of a 5 GB
  allowance. The trigger is gone. Re-render by hand when a client-side fix has
  to reach stored pages immediately (`gh workflow run prerender-books.yml -f
  refresh=9000`), and accept that otherwise the change arrives with the
  nightly slice.
- The sweep dispatches this job itself once it has added books
  (`gh workflow run prerender-books.yml` in `auto-add-books.yml`), because
  GitHub's own schedule for it lands hours late: 02:15 was observed running at
  08:43.
- The free plan allows 100,000 Worker requests a day and the site measured
  87,900 a day, which is why it answered 1027. A page view costs one request
  per image: 26 for a section (20 covers), 17 for the home page, 14 for a book
  page, and 29-32 more that the assets layer serves for free. Covers are
  therefore the largest removable block, ahead of the HTML itself; the next
  step, once the push trigger is gone, is to stop routing card covers through
  `/thumb` in the Worker.

`PRERENDER_META_BASE` makes `getStoredBookMeta()` read `/book-meta/<id>` over
HTTP when it runs outside a Worker, so the Actions render produces the same
page the Worker would have produced instead of falling back to archive.org.

The workflow needs two repository secrets: `ADMIN_PASSWORD` (already used by the
sweep) and `SUPABASE_SERVICE_ROLE_KEY`. Without them it warns and exits clean.

Measured on the first real pass: **14 pages a minute** rendered one at a time,
which is seven hours for the catalogue and more than the job's three-hour
timeout, so the job now runs six renders in flight and gets a six-hour budget.
The work is waiting on Supabase and on the stored metadata, not on the CPU,
which is why concurrency helps. A stored page answers with `x-huda-source: r2`
and is never rendered.

`scripts/warm-book-pages.ts` is the older edge-warming attempt and still runs at
the end of `auto-add-books.yml`; it is superseded by the prerender job.

The cursors live in KV, which is eventually consistent for about a minute: a
stale read only re-processes a few books, never loses one.

## Cover images are sized to their slot

`/thumb/<id>?w=240|320|400|640` renders through IIIF
(`iiif.archive.org/image/iiif/2/<id>%2Fpage%2Fn0/full/<w>,/0/default.jpg`) and
falls back to `n0_w300`, then `n0_thumb`, then the service image. Grid cards ask
for 240/320 through `srcSet`; the detail page asks for 640.

The 160 px thumbnail that shipped first was upscaled almost 3x on a desktop card
and looked soft. Card covers cost 8 KB then, 18-35 KB now; the section page still
scores 83 on mobile Lighthouse with TBT 0 ms. The first two cards of every grid
load eagerly (`eager` prop) so the cover that becomes the LCP element is not
deferred behind the lazy loader.

The fallback chain must follow the requested width. It used to fall straight to
the 319 px derivative, so a 640 or 800 px request still delivered a 319 px image
whenever IIIF had nothing for the item - invisible in the markup, obvious on
screen. Items that only carry a PDF (no page derivatives) have no real cover at
all; archive.org answers with a 320x220 PNG placeholder, which looks blurry when
stretched into a 3:4 box.

## Book enrichment (`src/lib/book-excerpt.ts`, `src/lib/book-details.ts`, `scripts/backfill-enrichment.ts`)

Every book page carries the opening passage of its scan. The text comes from the
item's `_djvu.txt` on archive.org, read with a 16 KB range request on the GitHub
runner - never inside a request - and stored as `excerpt` on the same R2 object
as the metadata. `POST /book-meta/<id>` merges, so the excerpt sweep can send one
field without owning the rest of the object.

archive.org OCR quality swings wildly. Reversed letter order, Latin noise on an
Arabic item and misplaced spaces all appear, so `looksReadable()` gates every
passage: glue-word frequency per thousand characters, the share of letters in
the book's own script, and the average token length. Roughly a third of the
catalogue passes; the rest store `null` and simply do not show the section.

Cursors live in KV under `warm:cursor`, `excerpt:cursor` and
`meta-backfill:cursor`; `/__meta/cursor?name=` only accepts those three names and
falls back to the metadata cursor for anything else.

## Related books (`getRelatedBooks` in `src/lib/seo-data.ts`)

Ranked, not "the first twelve in the category". Score = same author (10) +
shared title words (3 each, capped at 4) + same section (1); ties break on
identifier so a page always links to the same six books. Two small queries
(author, then up to 80 in the section) feed the ranking, and the section renders
covers at `?w=160` instead of a placeholder icon.

### Where a passage starts

The first pages of a scan are the title and copyright pages, and their OCR is the
worst in the file: "الحمد لله" arrives as "الام إن عب داف". `extractExcerpt()`
therefore drops front-matter lines by what they say (publisher, edition, ISBN,
phone, copyright) and then starts at the first line that is followed by more
prose - a line needs six words, an average word length of 4.2-9 and at least ten
glue words per thousand characters. `EXCERPT_VERSION` in the same module is
stored on every object, so raising it re-extracts what is already there instead
of leaving old passages in place.

### Author pages come from a reviewed list, never from the raw column

The catalogue's `author` column holds whatever archive.org's `creator` said,
which is usually the uploader account ("Yedali", "Free_Islamic_Books") and
sometimes a publisher or a title. `src/data/curated-authors.ts` therefore names
the 22 authors who get a page, together with the exact catalogue strings that
belong to each; `findCuratedAuthor` decides whether a book links to an author
page or shows the name as text. Add an author by adding the strings the
catalogue uses for them, and run `scripts/report-authors.ts` after a sweep to
see whether a renamed spelling dropped books from a page.

### The daily request allowance is a budget, not a suggestion

Workers Free stops serving the whole site at 100,000 requests a day (error 1027)
until 00:00 UTC. A sweep that costs two requests per book - one read, one write -
spends that allowance in one pass over 8,239 books, and three passes took the
site down for hours. Everything now goes through `POST /__meta/enrich` in
batches of 60, so a 500-book batch costs about 20 requests and a full pass
about 350. Never reintroduce per-book requests in a script.

### Never overwrite a passage with a failed request

`fetchExcerpt()` returns `null` when the item has no usable text and `undefined`
when the request itself failed (throttling, timeout, 5xx). The sweep stores
nothing on `undefined`, because writing null there deletes a good passage: an
early repair run lost passages for roughly one book in fifteen while archive.org
was throttling. One retry after 700 ms covers most throttles.

`REPAIR=1` re-extracts only the passages the current rules would reject
(`needsRepair`), and `REFILL_MISSING=1` retries books that ended with no passage,
so tightening the rules never costs a full sweep.

### Publication facts

The same sweep that stores the passage also reads
`/metadata/<id>/metadata` - kilobytes, unlike the full document - and stores
publisher, date and volume. Two rules keep the card honest: values like `None`,
`n/a`, `د.ن` and `s.n.` are discarded, and a date whose year equals the item's
`addeddate` year is treated as an upload date, not a publication date. That
leaves facts on about one book in six, so the card also shows the subjects
(present on nine in ten) and the file size; it renders only with two rows or
more. `detailsVersion` in the stored object lets a rules change force a re-sweep.

`subject` and `description` on archive.org are free text typed by whoever
uploaded the scan, so they carry emoji, bare numbers, the uploader's own name and
keyboard mash ("صثقصث"). `cleanSubjects()` keeps a label only when it reads like
a subject - several letters plus a phrase, the Arabic article, a common Arabic
ending, or a single Latin word - and `isPlausibleDescription()` drops blurbs with
fewer than three words. Both run at render time, so tuning them never needs a
re-sweep, and `bookFromStoredMeta()` applies them before the client component
receives the object.

## Deploy and caching (verified 2026-12-21)

- A push to `main` triggers the Cloudflare build on its own; the new version is
  live about ten minutes later. Probe with a route that only exists in the new
  commit, or with a response header, before assuming a fix is deployed.
- A GET route handler that never reads request state has its response reused for
  hours (the opennext incremental cache keeps it per URL, query string included).
  Anything the admin can change must read `cookies()`/`headers()` and answer with
  `cache-control: no-store`.
- `htmlCache` in `worker.ts` stores HTML for six hours, so a new client bundle is
  only picked up on a hard reload or a fresh query string.
- The donation goal card and the dialog both read `/api/donations/summary?t=<now>`
  when they mount or open, so a dashboard change shows up without a deploy.

## Book automation

- `scripts/auto-add-books.ts` walks sections in dashboard order, `ar` then `en`,
  `booksPerCategory` books per section, and resumes from the cursor kept in
  `automation_settings.last_run_summary.cursor`.
- `.github/workflows/auto-add-books.yml` sets `BOOK_COMPLETENESS=strict`,
  `MIN_BOOK_PAGES=20` and `MAX_BOOKS_PER_RUN=45`. Those env values win over the
  dashboard's `minBookPages` and `maxBooksPerRun` fields.
- The dashboard switch `automation_settings.enabled` is authoritative, and the
  workflow exits immediately while it is off.

## CPU budget on the free plan

- The free plan gives 10ms of CPU per request; a Next.js render costs more, and
  Cloudflare answers 1102. The stored pages in R2 are the only reason book and
  section pages stay under it.
- `/__meta/prerender` serves the store. A page answers with `x-huda-source: r2`
  when it came from R2; no header means the request was rendered. Sampling
  `https://hudalibrary.com/book/<slug>?probe=1` is the quickest way to tell
  whether a URL is covered.
- `worker.ts` answers crawler junk (`/.env`, `/wp-login.php`, any `*.php`) with a
  static 404, keeps rendered 404s in the edge cache for an hour, and shares one
  cached render between every `/reader?pdf=…` variant.
- `/api/admin/suggest` gates every row it is handed, so a page of 400 rows blows
  the budget on its own. It is capped at 60 rows per request now, and the sweep
  asks for 30.
- A book URL of the old `title--archiveId` shape never reaches the renderer:
  `prerender/alias/<lang>/<archiveId>` holds the canonical slug, so the Worker
  answers 308 from one read. Without the alias it serves the page stored under
  that exact slug, and otherwise a static 404. That is what keeps a crawler
  holding old links from spending the budget, and it also removes the JIT path
  that fetched archive.org and wrote a row for an id nobody had added.
- `scripts/prerender-books.ts` refreshes those aliases for rows whose `slug` is
  still the old shape, so new books keep the mapping current.
