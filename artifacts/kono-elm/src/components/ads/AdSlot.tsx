'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { AD_EMPTY_TIMEOUT_MS, adsEnabled, type AdZone } from '@/lib/ads';
import {
  ensureZoneScript,
  getAdsSnapshot,
  markZoneRendered,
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

/** A phone shows one ad per row; a desktop row fits two or three. */
function useRowCapacity(variant: AdVariant, maxPerRow: number): number {
  const [capacity, setCapacity] = useState(1);

  useEffect(() => {
    const measure = () => {
      if (variant === 'sidebar') {
        setCapacity(1);
        return;
      }
      const width = window.innerWidth;
      if (width >= 1024) setCapacity(Math.max(1, maxPerRow));
      else if (width >= 768) setCapacity(Math.min(2, Math.max(1, maxPerRow)));
      else setCapacity(1);
    };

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
    registerSlot(slot, priority, capacity, overlay);
    return () => releaseSlot(slot);
  }, [slot, priority, capacity, overlay]);

  // A visible ad is never taken away from its slot; an off-screen one may be
  // handed to a slot that needs it more, such as the download dialog.
  useEffect(() => {
    const node = sectionRef.current;
    if (!node || !zoneKeys) return;

    const observer = new IntersectionObserver(
      (entries) => setSlotVisible(slot, entries[0]?.isIntersecting ?? false),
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

    const countFilled = () => {
      let filled = 0;
      keys.forEach((key) => {
        if ((hostFor(key)?.childElementCount ?? 0) === 0) return;
        markZoneRendered(key);
        filled += 1;
      });
      return filled;
    };

    setStatus(countFilled() > 0 ? 'filled' : 'pending');

    let emptyTimer = 0;
    let injectTimer = 0;
    let confirmTimer = 0;
    let injected = false;

    const inject = () => {
      if (injected) return;
      injected = true;

      // The slots on a page settle their zones during the first commits;
      // injecting immediately would let a script fill a container that another
      // slot takes over a frame later, and a zone fills once.
      injectTimer = window.setTimeout(() => {
        zonesRef.current.forEach((zone) => {
          const host = hostFor(zone.key);
          if (host) void ensureZoneScript(zone, host);
        });

        // An ad blocker or an unsold zone leaves every container empty; an
        // empty frame with a border reads as a broken page, so the slot hides.
        emptyTimer = window.setTimeout(() => {
          if (countFilled() === 0) setStatus('empty');
        }, AD_EMPTY_TIMEOUT_MS);
      }, 250);
    };

    const fillObserver = new MutationObserver(() => {
      if (countFilled() === 0) return;
      window.clearTimeout(emptyTimer);
      setStatus('filled');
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
      const margin = 800;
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
      { rootMargin: '800px 0px', threshold: 0 }
    );
    viewportObserver.observe(section);

    return () => {
      fillObserver.disconnect();
      viewportObserver.disconnect();
      window.clearTimeout(confirmTimer);
      window.clearTimeout(emptyTimer);
      window.clearTimeout(injectTimer);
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
