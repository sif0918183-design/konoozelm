/**
 * Adsterra native banner configuration.
 *
 * A native banner zone renders into `#container-<key>` and the script it ships
 * fills a single container per document, so one zone = one placement per page.
 * More placements mean more zones: list them (as JSON) in
 * NEXT_PUBLIC_ADSTERRA_NATIVE_ZONES and every ad slot on the page fills in
 * priority order. `AdSlot` hides itself when no zone is left, so a page with a
 * single zone shows one ad and no empty frames. Zones may live on different
 * hosts; `adHosts` carries every origin for the preconnect hints.
 */

export interface AdZone {
  /** Adsterra zone key, also the suffix of the container id. */
  key: string;
  /** Script URL that ships the zone. */
  src: string;
  /** A HilltopAds zone draws itself from a pasted snippet, not into a container. */
  provider?: 'adsterra' | 'hilltop';
}

/**
 * The zones the site ships with. The first one feeds the most important slot of
 * a page, the next one the second, and so on, so the order is the order of
 * priority, not of appearance.
 */
const DEFAULT_NATIVE_ZONES: AdZone[] = [
  { key: '838e1e76c3f7ff0764960ef4dde3f1fa', src: 'https://bauval.org/21/838e1e76c3f7ff0764960ef4dde3f1fa' },
  { key: '6228a2da0e11c68095dcd295e6e07aae', src: 'https://bauval.org/21/6228a2da0e11c68095dcd295e6e07aae' },
  { key: '530f28fb7d6de19c1e57d12445895ef5', src: 'https://bauval.org/21/530f28fb7d6de19c1e57d12445895ef5' },
  { key: 'e932f48f75ddb79754777632c48724ef', src: 'https://bauval.org/21/e932f48f75ddb79754777632c48724ef' },
  { key: 'a274290ba33f3925ca01ec043af18c3b', src: 'https://bauval.org/21/a274290ba33f3925ca01ec043af18c3b' },
  { key: '17b6b0643dfbdfa818ed3b6b64955569', src: 'https://bauval.org/21/17b6b0643dfbdfa818ed3b6b64955569' },
  { key: 'd8714348a6df3f73599e92377174a017', src: 'https://bicea.org/21/d8714348a6df3f73599e92377174a017' },
  { key: '14e9eaec175b0b941fd81341eb97fdf8', src: 'https://bellnewyork.org/21/14e9eaec175b0b941fd81341eb97fdf8' },
];

function parseZones(raw: string | undefined): AdZone[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const candidates: unknown[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) candidates.push(...parsed);
    } catch {
      return [];
    }
  } else {
    candidates.push(...trimmed.split(','));
  }

  const zones: AdZone[] = [];
  candidates.forEach((entry) => {
    if (typeof entry === 'string') {
      const [key, src] = entry.split('|').map((part) => part.trim());
      if (key && src) zones.push({ key, src });
      return;
    }
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const key = typeof record.key === 'string' ? record.key.trim() : '';
      const src = typeof record.src === 'string' ? record.src.trim() : '';
      if (key && src && !zones.some((zone) => zone.key === key)) zones.push({ key, src });
    }
  });

  return zones;
}

const configuredZones = parseZones(process.env.NEXT_PUBLIC_ADSTERRA_NATIVE_ZONES);

export const adZones: AdZone[] =
  configuredZones.length > 0 ? configuredZones : DEFAULT_NATIVE_ZONES;

export const adsEnabled = process.env.NEXT_PUBLIC_ADS_ENABLED !== 'false';

/**
 * Social Bar: one script per document, no container. It draws its own floating
 * icon and expands on click, so it adds a placement to every page without
 * competing with the native zones for a slot - the native banner fill rate on
 * Tier-3 traffic is low, and this format is sold per impression instead.
 *
 * Loaded after the page settles: the script is not part of the first paint, and
 * blocking on it costs the LCP the whole prerender exists to protect.
 */
export const socialBarSrc =
  process.env.NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SRC?.trim() ||
  'https://bauval.org/14/502119867360dcf8fb64639f085d4a66';

/**
 * How far outside the viewport a slot still asks for an ad. A phone shows about
 * one screen before the reader scrolls, so 1200px covers the next block; an ad
 * further down is fetched for a scroll that may never happen and still costs
 * the page its CPU budget.
 */
export const AD_PREFETCH_MARGIN_PX = 1_200;

/** How long the pre-reader interstitial stays on screen. */
export const readerAdSeconds = (() => {
  const value = Number(process.env.NEXT_PUBLIC_READER_AD_SECONDS);
  return Number.isFinite(value) && value >= 0 && value <= 30 ? value : 6;
})();

/** A slot that is still empty after this long is an unsold/blocked ad: hide it. */
export const AD_EMPTY_TIMEOUT_MS = 10_000;

/** Off-screen slots wait longer, because nobody sees the gap they leave. */
export const AD_EMPTY_TIMEOUT_OFFSCREEN_MS = 25_000;

/** A zone that painted nothing gets one more script run before it is written off. */
export const AD_RETRY_AFTER_MS = 6_000;

/**
 * Second provider. Adsterra sells eight zones and often fills three of them, so
 * every slot past the third stayed blank; HilltopAds takes those leftovers.
 *
 * Its code is one obfuscated loader per zone and the format is decided on their
 * side (banner, in-page push, popunder, video), so the snippet is pasted where
 * the ad should sit and the network draws it there. The zones are pasted in the
 * order they should be spent: the first one a page reaches for is the first in
 * this list.
 */
const DEFAULT_HILLTOP_ZONES: AdZone[] = [
  {
    key: 'ht-1',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/b.XtVjsgdhGYlE0FYQWocD/DeFm/9RuXZ/UiltkdPbTbcf0tNgDLED2zMyD/UJtJNHzeQ/0/MnTBYMwBOUQ_',
  },
  {
    key: 'ht-2',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/boXdVts.dIGylx0XYfWQcd/VePmR9/ulZeUBlakQPLTBcG0eNVDMEc1LOVTvMQtSNizeQS0_MZTOUh5/Newi',
  },
  {
    key: 'ht-3',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/bxX_VUs.dGG/l/0HYRWQcl/YebmK9/u/ZsUOl/kOP/Twch0_MZzEghz/NyDVkJt_N/zbQ/z/ODDjMe1FMUwO',
  },
  {
    key: 'ht-4',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/bMXzV.sLdRGil/0iYCW/cm/debm/9TuBZ/Ukl/kNPsTtct0/Mnz_ghw/O/DgkStBNwzdQdz/OZDtAo5CMXw_',
  },
  {
    key: 'ht-5',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/b.X/V/shd/Gmlq0/YnWUcu/zeIms9GuMZ/UAlCk/P/TWcR0vM_z_g/wsOADrkktTNIzBQUz/OiDhAt5fMSwO',
  },
  {
    key: 'ht-6',
    provider: 'hilltop',
    src: 'https://acidic-sock.com/b/XrV.sTdmGkla0NYrWicN/YeTm_9/uGZYUVl/k/PeT/cm0TNMDOc/5YNKDSkCt/NVzUQa0TNFzwk/1/MUwe',
  },
];

const configuredHilltop = parseZones(process.env.NEXT_PUBLIC_HILLTOP_ZONES).map((zone) => ({
  ...zone,
  provider: 'hilltop' as const,
}));

export const hilltopZones: AdZone[] =
  configuredHilltop.length > 0 ? configuredHilltop : DEFAULT_HILLTOP_ZONES;

/**
 * How many HilltopAds zones one page may spend. Their own guidance is not to
 * stack zones on a page, and a format that covers the screen would cost more in
 * readers than it earns; three leaves room for the leftovers without burying
 * the page. Raise it with NEXT_PUBLIC_HILLTOP_PER_PAGE when the panel shows a
 * mix that renders inside the slot (banners) rather than over the page.
 */
export const hilltopPerPage = (() => {
  const value = Number(process.env.NEXT_PUBLIC_HILLTOP_PER_PAGE);
  if (!Number.isFinite(value)) return 3;
  return Math.min(Math.max(Math.trunc(value), 0), DEFAULT_HILLTOP_ZONES.length);
})();

export const hilltopEnabled = process.env.NEXT_PUBLIC_HILLTOP_ENABLED !== 'false' && hilltopPerPage > 0;

/**
 * The vendor's tag, rebuilt from the zone URL. It has to run as an inline
 * script: it inserts its loader before `document.currentScript`, which is how
 * the network learns where the ad belongs, and an external src would lose it.
 */
export function hilltopSnippet(src: string): string {
  return (
    '(function(cfg){var d=document,s=d.createElement("script"),' +
    'l=d.currentScript||d.scripts[d.scripts.length-1];s.settings=cfg||{};' +
    `s.src=${JSON.stringify(src)};s.async=true;` +
    's.referrerPolicy="no-referrer-when-downgrade";l.parentNode.insertBefore(s,l);})({})'
  );
}

export function adOrigin(zone: AdZone): string {
  try {
    return new URL(zone.src).origin;
  } catch {
    return '';
  }
}

/** Every origin a banner can come from: zones need not share a host. */
export const adHosts: string[] = Array.from(
  new Set(
    [
      ...adZones.map((zone) => adOrigin(zone)),
      adOrigin({ key: 'social-bar', src: socialBarSrc }),
      ...hilltopZones.map((zone) => adOrigin(zone)),
    ].filter((origin) => origin.length > 0)
  )
);
