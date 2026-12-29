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
  /** Unique per page instance: the id the slot registry binds the zone to. */
  slot: string;
  /** Higher wins when the page has more slots than zones. */
  priority?: number;
  variant?: AdVariant;
  title?: string;
  /** Set false where the surrounding card already labels the placement. */
  showLabel?: boolean;
  /** Dialog placement: may take a zone from the page it covers. */
  overlay?: boolean;
  className?: string;
}

const VARIANT_CLASS: Record<AdVariant, string> = {
  wide: 'w-full my-6',
  inline: 'w-full my-4',
  sidebar: 'w-full my-4',
};

export default function AdSlot({
  slot,
  priority = 50,
  variant = 'wide',
  title,
  showLabel = true,
  overlay = false,
  className,
}: AdSlotProps) {
  const pathname = usePathname();
  const isEnglish = pathname?.startsWith('/en');
  const slotRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'pending' | 'filled' | 'empty'>('pending');

  const zone = useSyncExternalStore<AdZone | null>(
    subscribeAds,
    () => getAdsSnapshot()[slot] ?? null,
    () => null
  );

  useEffect(() => {
    if (!adsEnabled) return;
    registerSlot(slot, priority, overlay);
    return () => releaseSlot(slot);
  }, [slot, priority, overlay]);

  // A visible ad is never taken away from its slot; an off-screen one may be
  // handed to a higher-priority slot such as the download dialog.
  useEffect(() => {
    const node = slotRef.current;
    if (!node || !zone) return;

    const observer = new IntersectionObserver(
      (entries) => setSlotVisible(slot, entries[0]?.isIntersecting ?? false),
      { threshold: 0.4 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [slot, zone]);

  useEffect(() => {
    if (!zone) return;
    const host = hostRef.current;
    const section = slotRef.current;
    if (!host || !section) return;

    setStatus(host.childElementCount > 0 ? 'filled' : 'pending');

    let emptyTimer = 0;
    let injectTimer = 0;
    let injected = false;

    const inject = () => {
      if (injected) return;
      injected = true;

      // The slots on a page settle their zones during the first commit;
      // injecting immediately would let the script fill a container that a
      // higher-priority slot takes over a frame later, and a zone fills once.
      injectTimer = window.setTimeout(() => {
        void ensureZoneScript(zone, host);

        // An ad blocker or an unsold zone leaves the container empty; an empty
        // frame with a border reads as a broken page, so the slot hides itself.
        emptyTimer = window.setTimeout(() => {
          if (host.childElementCount === 0) setStatus('empty');
        }, AD_EMPTY_TIMEOUT_MS);
      }, 250);
    };

    const fillObserver = new MutationObserver(() => {
      if (host.childElementCount === 0) return;
      window.clearTimeout(emptyTimer);
      setStatus('filled');
      markZoneRendered(zone.key);
      fillObserver.disconnect();
    });
    fillObserver.observe(host, { childList: true, subtree: true });

    // Nothing is requested until the slot is within a screen of the viewport.
    // An ad below the fold cannot be seen, so fetching it early only costs the
    // page its LCP and TBT (the numbers that decide the search ranking the
    // traffic comes from). A page whose content arrives late reports every
    // slot near the top for a moment, so an intersection is re-measured before
    // it counts.
    const nearViewport = () => {
      const rect = section.getBoundingClientRect();
      const margin = 800;
      return rect.height > 0 && rect.top <= window.innerHeight + margin && rect.bottom >= -margin;
    };

    let confirmTimer = 0;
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
  }, [zone]);

  if (!adsEnabled || !zone || status === 'empty') return null;

  const label = isEnglish ? 'Advertisement' : 'إعلان';

  return (
    <section
      ref={slotRef}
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
        ref={hostRef}
        id={`container-${zone.key}`}
        className="flex w-full items-center justify-center overflow-hidden"
      />
    </section>
  );
}
