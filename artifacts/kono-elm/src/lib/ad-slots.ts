import { adZones, type AdZone } from '@/lib/ads';

/**
 * Client-side bookkeeping for one document.
 *
 * A zone can only be mounted once, so the slots on a page compete for the
 * configured zones. A slot that loses the race renders nothing. A rendered
 * zone never leaves a slot the reader can see; it only moves when its slot is
 * off-screen, which is the download dialog's case (an ad nobody sees while the
 * modal is open is worse than the same ad inside the modal).
 */

interface SlotRecord {
  priority: number;
  order: number;
  zone: AdZone | null;
  visible: boolean;
  /** A slot inside a dialog covers the page, so nothing it takes is on screen. */
  overlay: boolean;
}

const slots = new Map<string, SlotRecord>();
const boundZones = new Map<string, string>();
const renderedZones = new Set<string>();
const listeners = new Set<() => void>();

const injectedInto = new WeakMap<Element, string>();

let order = 0;
let snapshot: Record<string, AdZone | null> = {};

function publish() {
  const next: Record<string, AdZone | null> = {};
  slots.forEach((slot, id) => {
    next[id] = slot.zone;
  });
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function freeZone(): AdZone | null {
  return adZones.find((zone) => !boundZones.has(zone.key)) ?? null;
}

/**
 * A less important slot hands its zone over, unless the reader can see the ad.
 * A dialog slot is exempt: it hides the page it takes the zone from.
 */
function stealableZone(priority: number, overlay: boolean): { id: string; zone: AdZone } | null {
  const candidates = Array.from(slots.entries()).filter(([, slot]) => {
    if (!slot.zone || slot.priority >= priority) return false;
    if (overlay) return true;
    return !renderedZones.has(slot.zone.key) || !slot.visible;
  });

  if (candidates.length === 0) return null;

  const weakest = candidates.reduce((lowest, current) =>
    current[1].priority < lowest[1].priority ? current : lowest
  );

  return { id: weakest[0], zone: weakest[1].zone as AdZone };
}

export function registerSlot(id: string, priority: number, overlay = false): void {
  if (slots.has(id)) return;

  let zone = freeZone();
  if (!zone) {
    const victim = stealableZone(priority, overlay);
    if (victim) {
      const record = slots.get(victim.id);
      if (record) record.zone = null;
      boundZones.set(victim.zone.key, id);
      zone = victim.zone;
    }
  } else {
    boundZones.set(zone.key, id);
  }

  slots.set(id, { priority, order: order++, zone, visible: true, overlay });
  publish();
}

/**
 * Hands a zone freed by an unmounted slot to a slot that is still waiting. A
 * zone that already rendered can move: the script runs again for the new
 * container, which is how the page ad comes back when the dialog closes.
 */
function rebalance(): void {
  adZones.forEach((zone) => {
    if (boundZones.has(zone.key)) return;

    const waiting = Array.from(slots.entries())
      .filter(([, slot]) => !slot.zone)
      .sort((a, b) => b[1].priority - a[1].priority || a[1].order - b[1].order)[0];

    if (!waiting) return;
    waiting[1].zone = zone;
    boundZones.set(zone.key, waiting[0]);
  });
}

export function releaseSlot(id: string): void {
  const record = slots.get(id);
  if (!record) return;
  if (record.zone && boundZones.get(record.zone.key) === id) {
    boundZones.delete(record.zone.key);
  }
  slots.delete(id);
  rebalance();
  publish();
}

export function markZoneRendered(key: string): void {
  renderedZones.add(key);
}

export function setSlotVisible(id: string, visible: boolean): void {
  const record = slots.get(id);
  if (!record || record.visible === visible) return;
  record.visible = visible;
}

export function getSlotZone(id: string): AdZone | null {
  return slots.get(id)?.zone ?? null;
}

export function getAdsSnapshot(): Record<string, AdZone | null> {
  return snapshot;
}

export function subscribeAds(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Runs the zone script for one container. It has to run again for a container
 * this document has not filled yet (a client-side navigation replaces the
 * whole tree), but not twice for the same node.
 */
export function ensureZoneScript(zone: AdZone, container: Element): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (injectedInto.get(container) === zone.key) return Promise.resolve();

  injectedInto.set(container, zone.key);

  return new Promise<void>((resolve) => {
    const script = document.createElement('script');
    script.src = zone.src;
    script.async = true;
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('fetchpriority', 'high');
    script.onload = () => resolve();
    script.onerror = () => resolve();
    (document.head || document.body).appendChild(script);
  });
}
