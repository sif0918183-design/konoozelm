'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  AD_EMPTY_TIMEOUT_MS,
  AD_PREFETCH_MARGIN_PX,
  AD_EMPTY_TIMEOUT_OFFSCREEN_MS,
  AD_RETRY_AFTER_MS,
  adsEnabled,
  hilltopEnabled,
  type AdZone,
} from '@/lib/ads';
import {
  ensureZoneScript,
  getAdsSnapshot,
  hilltopLeft,
  injectHilltopZone,
  markZoneRendered,
  pickHilltopZone,
  registerSlot,
  releaseSlot,
  setSlotVisible,
  subscribeAds,
} from '@/lib/ad-slots';

type AdVariant = 'wide' | 'inline' | 'sidebar';

interface AdSlotProps {
  /** Unique per page instance: the id the slot registry binds the zones to. */
  slot: string;
  /** Higher wins when the page has more slots than zones. */
  priority?: number;
  variant?: AdVariant;
  title?: string;
  /** Set false where the surrounding card already labels the placement. */
  showLabel?: boolean;
  /** Dialog placement: may take a zone from the page it covers. */
  overlay?: boolean;
  /** Ads to put side by side on a wide screen (1 on a phone, always). */
  maxPerRow?: number;
  className?: string;
}

const VARIANT_CLASS: Record<AdVariant, string> = {
  wide: 'w-full my-6',
  inline: 'w-full my-4',
  sidebar: 'w-full my-4',
};

const EMPTY_ZONES: AdZone[] = [];

interface AdDebugSlot {
  zones: { key: string; injected: boolean; filled: boolean }[];
  visible: boolean;
}

/**
 * `window.__hudaAds` answers, on a real device, the question a dashboard
 * cannot: did the zone script run, and did it paint anything. Console:
 * `__hudaAds.slots` for the detail, `__hudaAds.summary()` for the count.
 */
function installAdDebug(): void {
  if (typeof window === 'undefined') return;
  const host = window as unknown as {
    __hudaAds?: { slots: Record<string, AdDebugSlot>; summary?: () => Record<string, number> };
  };
  if (host.__hudaAds) return;

  const store = {
    slots: {} as Record<string, AdDebugSlot>,
    summary: () => {
      // Counted from the DOM, not from the last report: a container can fill
      // after the slot stopped watching it.
      const containers = Array.from(document.querySelectorAll('[id^="container-"]'));
      let visible = 0;
      Object.values(store.slots).forEach((entry) => {
        if (entry.visible) visible += 1;
      });
      return {
        slots: Object.keys(store.slots).length,
        containers: containers.length,
        filled: containers.filter((element) => element.childElementCount > 0).length,
        hilltop: document.querySelectorAll('script[data-huda-hilltop]').length,
        visible,
        socialBar: document.querySelector('script[data-huda-social-bar]') ? 1 : 0,
      };
    },
  };
  host.__hudaAds = store;
  mountAdDebugPanel(store);
}

/**
 * `?adsdebug=1` shows the same counts on the page, which is the only practical
 * way to answer "did this phone get an ad" while holding the phone: Adsterra
 * counts an impression per zone that painted, and a container that stayed
 * empty earns nothing however many slots the page declares.
 */
function mountAdDebugPanel(store: { slots: Record<string, AdDebugSlot>; summary?: () => Record<string, number> }): void {
  if (typeof window === 'undefined') return;
  if (!/[?&]adsdebug=1/.test(window.location.search)) return;
  if (document.getElementById('huda-ads-debug')) return;

  const panel = document.createElement('div');
  panel.id = 'huda-ads-debug';
  panel.dir = 'ltr';
  panel.style.cssText = [
    'position:fixed', 'z-index:2147483647', 'bottom:8px', 'left:8px', 'right:8px',
    'max-height:45vh', 'overflow:auto', 'background:rgba(12,30,26,.95)', 'color:#f7f1e3',
    'font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace', 'padding:8px 10px',
    'border-radius:10px', 'box-shadow:0 8px 24px rgba(0,0,0,.4)', 'white-space:pre-wrap'
  ].join(';');

  const paint = () => {
    const summary = store.summary ? store.summary() : { slots: 0, containers: 0, filled: 0, visible: 0 };
    const rows = Object.entries(store.slots).map(([id, slot]) => {
      const zones = slot.zones
        .map((zone) => `${zone.key}${zone.filled ? '=ad' : zone.injected ? '=empty' : '=idle'}`)
        .join(' ');
      return `${id.slice(0, 22)} ${slot.visible ? 'in-view' : 'off-screen'} ${zones}`;
    });
    panel.textContent =
      `slots ${summary.slots} | containers ${summary.containers} | filled ${summary.filled} | visible ${summary.visible} | social ${summary.socialBar ?? 0} | hilltop ${summary.hilltop ?? 0}\n` +
      rows.join('\n');
  };

  paint();
  window.setInterval(paint, 2000);
  document.body.appendChild(panel);
}

/** A phone shows one ad per row; a desktop row fits two or three. */
function measureCapacity(variant: AdVariant, maxPerRow: number): number {
  if (typeof window === 'undefined' || variant === 'sidebar') return 1;
  const width = window.innerWidth;
  if (width >= 1024) return Math.max(1, maxPerRow);
  if (width >= 768) return Math.min(2, Math.max(1, maxPerRow));
  return 1;
}

function useRowCapacity(variant: AdVariant, maxPerRow: number): number {
  // Measured on the first render, not after it: registering the slot with a
  // capacity of one and raising it a commit later moves zones between slots,
  // and every move rebuilds a container the ad script may already have filled.
  const [capacity, setCapacity] = useState(() => measureCapacity(variant, maxPerRow));

  useEffect(() => {
    const measure = () => setCapacity(measureCapacity(variant, maxPerRow));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [variant, maxPerRow]);

  return capacity;
}

export default function AdSlot({
  slot,
  priority = 50,
  variant = 'wide',
  title,
  showLabel = true,
  overlay = false,
  maxPerRow = 3,
  className,
}: AdSlotProps) {
  const pathname = usePathname();
  const isEnglish = pathname?.startsWith('/en');
  const sectionRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(false);
  const [status, setStatus] = useState<'pending' | 'filled' | 'empty'>('pending');

  const capacity = useRowCapacity(variant, maxPerRow);

  const zones = useSyncExternalStore<AdZone[]>(
    subscribeAds,
    () => getAdsSnapshot()[slot] ?? EMPTY_ZONES,
    () => EMPTY_ZONES
  );
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const zoneKeys = zones.map((zone) => zone.key).join(',');

  useEffect(() => {
    if (!adsEnabled) return;
    installAdDebug();
    registerSlot(slot, priority, capacity, overlay);
    return () => releaseSlot(slot);
  }, [slot, priority, capacity, overlay]);

  // A visible ad is never taken away from its slot; an off-screen one may be
  // handed to a slot that needs it more, such as the download dialog.
  useEffect(() => {
    const node = sectionRef.current;
    if (!node || !zoneKeys) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? false;
        visibleRef.current = visible;
        setSlotVisible(slot, visible);
      },
      { threshold: 0.4 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [slot, zoneKeys]);

  useEffect(() => {
    const section = sectionRef.current;
    const grid = gridRef.current;
    if (!section || !grid || !zoneKeys) return;

    const keys = zoneKeys.split(',');
    const hostFor = (key: string) => grid.querySelector<HTMLDivElement>(`[id="container-${key}"]`);

    // A container that holds an iframe the network left blank still has a child,
    // so "did the slot fill" is measured on height: a creative is at least a
    // line tall, an empty response is a zero-height frame.
    const painted = (host: Element | null): boolean => {
      if (!host || host.childElementCount === 0) return false;
      return Array.from(host.children).some((child) => child.getBoundingClientRect().height >= 20);
    };

    // A container taken over by the second provider is not an Adsterra zone
    // that painted, so it must stay available to another slot.
    const fallbackKeys = new Set<string>();

    const countFilled = () => {
      let filled = 0;
      keys.forEach((key) => {
        if (!painted(hostFor(key))) return;
        if (!fallbackKeys.has(key)) markZoneRendered(key);
        filled += 1;
      });
      return filled;
    };

    // Read by `window.__hudaAds` in the browser console: it answers "did the
    // script run, and did it paint anything" without a second dashboard.
    const report = () => {
      if (typeof window === 'undefined') return;
      const view = (window as unknown as { __hudaAds?: { slots: Record<string, AdDebugSlot> } }).__hudaAds;
      if (!view) return;
      view.slots[slot] = {
        zones: keys.map((key) => ({
          key: key.slice(0, 8),
          injected: injectedKeys.has(key),
          filled: painted(hostFor(key)),
        })),
        visible: visibleRef.current,
      };
    };

    const injectedKeys = new Set<string>();
    let startedAt = 0;
    let emptyTimer = 0;
    let retryTimer = 0;
    let injectTimer = 0;
    let confirmTimer = 0;
    let injected = false;
    let hilltopInjected = false;
    let hilltopTimer = 0;

    // Adsterra sells a zone or answers with nothing, and it fills three of the
    // eight on a good day. Every container it left blank gets a HilltopAds zone
    // pasted into it instead of staying a hole in the row.
    const fillEmptyContainers = (): boolean => {
      if (hilltopInjected || overlay || !hilltopEnabled) return false;

      const seed = slot.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0);
      let filled = false;

      keys.forEach((key, index) => {
        const host = hostFor(key);
        if (!host || painted(host) || hilltopLeft() === 0) return;
        const zone = pickHilltopZone(seed + index);
        if (!zone) return;
        injectHilltopZone(zone, host);
        fallbackKeys.add(key);
        filled = true;
      });

      if (!filled) return false;

      hilltopInjected = true;
      // The second provider answers with nothing as well when it has no ad for
      // this visitor, and a box that never fills is worse than no box.
      hilltopTimer = window.setTimeout(() => {
        if (countFilled() > 0) return;
        setStatus('empty');
      }, 8_000);
      return true;
    };

    // An ad blocker or an unsold zone leaves every container empty; an empty
    // frame reads as a broken page, so the slot hides — but a slot nobody can
    // see may wait much longer, because the ad that arrives late is still an
    // ad the reader will see when they scroll down to it.
    const hideWhenEmpty = () => {
      const settled = visibleRef.current || Date.now() - startedAt >= AD_EMPTY_TIMEOUT_OFFSCREEN_MS;
      if (!settled) {
        emptyTimer = window.setTimeout(hideWhenEmpty, 5_000);
        return;
      }

      const usedFallback = fillEmptyContainers();
      if (countFilled() > 0 || usedFallback) {
        setStatus('filled');
        report();
        return;
      }
      setStatus('empty');
    };

    const runScripts = (again: boolean) => {
      zonesRef.current.forEach((zone) => {
        const host = hostFor(zone.key);
        if (!host) return;
        injectedKeys.add(zone.key);
        void ensureZoneScript(zone, host, again);
      });
      report();
    };

    setStatus(countFilled() > 0 ? 'filled' : 'pending');

    const inject = () => {
      if (injected) return;
      injected = true;

      // The slots on a page settle their zones during the first commits;
      // injecting immediately would let a script fill a container that another
      // slot takes over a frame later, and a zone fills once.
      injectTimer = window.setTimeout(() => {
        startedAt = Date.now();
        runScripts(false);

        // A zone answers with nothing when the network has no ad for it this
        // minute; one more run often fills it. Only the containers that stayed
        // empty are retried, so a zone that painted is never asked twice.
        retryTimer = window.setTimeout(() => {
          const empties = zonesRef.current.filter((zone) => !painted(hostFor(zone.key)));
          if (empties.length === 0) return;
          empties.forEach((zone) => {
            const host = hostFor(zone.key);
            if (!host) return;
            injectedKeys.add(zone.key);
            void ensureZoneScript(zone, host, true);
          });
          report();
        }, AD_RETRY_AFTER_MS);

        emptyTimer = window.setTimeout(hideWhenEmpty, AD_EMPTY_TIMEOUT_MS);
      }, 250);
    };

    const fillObserver = new MutationObserver(() => {
      if (countFilled() === 0) return;
      window.clearTimeout(emptyTimer);
      setStatus('filled');
      report();
      fillObserver.disconnect();
    });
    fillObserver.observe(grid, { childList: true, subtree: true });

    // Nothing is requested until the slot is within a screen of the viewport.
    // An ad below the fold cannot be seen, so fetching it early only costs the
    // page its LCP and TBT (the numbers that decide the search ranking the
    // traffic comes from). A page whose content arrives late reports every slot
    // near the top for a moment, so an intersection is re-measured first.
    const nearViewport = () => {
      const rect = section.getBoundingClientRect();
      const margin = AD_PREFETCH_MARGIN_PX;
      return rect.height > 0 && rect.top <= window.innerHeight + margin && rect.bottom >= -margin;
    };

    const viewportObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        window.clearTimeout(confirmTimer);
        confirmTimer = window.setTimeout(() => {
          if (!nearViewport()) return;
          viewportObserver.disconnect();
          inject();
        }, 400);
      },
      { rootMargin: `${AD_PREFETCH_MARGIN_PX}px 0px`, threshold: 0 }
    );
    viewportObserver.observe(section);

    return () => {
      fillObserver.disconnect();
      viewportObserver.disconnect();
      window.clearTimeout(confirmTimer);
      window.clearTimeout(emptyTimer);
      window.clearTimeout(injectTimer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(hilltopTimer);
    };
  }, [zoneKeys]);

  if (!adsEnabled || zones.length === 0 || status === 'empty') return null;

  const label = isEnglish ? 'Advertisement' : 'إعلان';
  const columns = Math.max(1, zones.length);

  return (
    <section
      ref={sectionRef}
      data-ad-slot={slot}
      aria-label={label}
      className={cn(
        'flex flex-col items-center justify-center gap-1.5 overflow-hidden',
        VARIANT_CLASS[variant],
        status === 'pending' && 'min-h-[100px]',
        className
      )}
    >
      {title ? (
        <div className="flex w-full items-center justify-between gap-3 px-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
            {title}
          </span>
          <span className="rounded-full border border-gold-200 bg-gold-50 px-2.5 py-0.5 text-[10px] font-bold text-gold-700">
            {isEnglish ? 'Sponsored' : 'مدعوم'}
          </span>
        </div>
      ) : showLabel ? (
        <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400/80">
          {label}
        </span>
      ) : null}
      <div
        ref={gridRef}
        className="grid w-full gap-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {zones.map((zone) => (
          <div
            key={zone.key}
            id={`container-${zone.key}`}
            className="flex w-full items-center justify-center overflow-hidden"
          />
        ))}
      </div>
    </section>
  );
}
