import {
  adZones,
  hilltopEnabled,
  hilltopPerPage,
  hilltopSnippet,
  hilltopZones,
  type AdZone,
} from '@/lib/ads';

/**
 * Client-side bookkeeping for one document.
 *
 * A zone fills exactly one container, so the zones of a page are shared out
 * among its slots: a slot asks for a capacity (one ad on a phone, up to three
 * across a desktop row) and the registry hands out one zone per slot per pass,
 * which spreads six zones over six rows instead of filling the first two. A
 * zone that painted an ad a reader can see never moves; one that is off-screen
 * or not painted yet may be handed to a slot that needs it more, and a dialog
 * slot may take any zone because it covers the page it borrows from.
 */

interface SlotRecord {
  priority: number;
  order: number;
  capacity: number;
  zones: AdZone[];
  visible: boolean;
  overlay: boolean;
}

const slots = new Map<string, SlotRecord>();
const bound = new Map<string, string>();
const rendered = new Set<string>();
const listeners = new Set<() => void>();
const injectedInto = new WeakMap<Element, string>();

const EMPTY: AdZone[] = [];

let order = 0;
let snapshot: Record<string, AdZone[]> = {};

function publish() {
  const next: Record<string, AdZone[]> = {};
  slots.forEach((slot, id) => {
    next[id] = slot.zones.slice();
  });
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function isLocked(zone: AdZone): boolean {
  const ownerId = bound.get(zone.key);
  if (!ownerId) return false;
  const owner = slots.get(ownerId);
  if (!owner) return false;
  if (owner.overlay) return true;
  return rendered.has(zone.key) && owner.visible;
}

function assign() {
  adZones.forEach((zone) => {
    if (!isLocked(zone)) bound.delete(zone.key);
  });

  const ordered = Array.from(slots.entries()).sort(
    (a, b) => b[1].priority - a[1].priority || a[1].order - b[1].order
  );

  ordered.forEach(([id, slot]) => {
    slot.zones = slot.zones.filter((zone) => bound.get(zone.key) === id);
  });

  const free = adZones.filter((zone) => !bound.has(zone.key));
  const overlays = ordered.filter(([, slot]) => slot.overlay);
  const rows = ordered.filter(([, slot]) => !slot.overlay);

  // A dialog covers the page: it takes what it needs, and takes a painted zone
  // from the least important row when every zone is busy.
  overlays.forEach(([id, slot]) => {
    while (slot.zones.length < slot.capacity) {
      const donor = rows
        .filter(([, row]) => row.zones.length > 0)
        .sort((a, b) => a[1].priority - b[1].priority)[0];
      const zone = free.shift() ?? (donor ? donor[1].zones.pop() : undefined);
      if (!zone) break;
      bound.delete(zone.key);
      slot.zones.push(zone);
      bound.set(zone.key, id);
    }
  });

  let handedOut = true;
  while (free.length > 0 && handedOut) {
    handedOut = false;
    for (const [id, slot] of rows) {
      if (free.length === 0) break;
      if (slot.zones.length >= slot.capacity) continue;
      const zone = free.shift() as AdZone;
      slot.zones.push(zone);
      bound.set(zone.key, id);
      handedOut = true;
    }
  }
}

export function registerSlot(id: string, priority: number, capacity = 1, overlay = false): void {
  const existing = slots.get(id);
  if (existing) {
    existing.priority = priority;
    existing.capacity = capacity;
    existing.overlay = overlay;
  } else {
    slots.set(id, { priority, order: order++, capacity, zones: [], visible: true, overlay });
  }
  assign();
  publish();
}

export function releaseSlot(id: string): void {
  if (!slots.has(id)) return;
  slots.delete(id);
  assign();
  publish();
}

export function setSlotVisible(id: string, visible: boolean): void {
  const record = slots.get(id);
  if (!record || record.visible === visible) return;
  record.visible = visible;
}

export function markZoneRendered(key: string): void {
  rendered.add(key);
}

export function getSlotZones(id: string): AdZone[] {
  return slots.get(id)?.zones ?? EMPTY;
}

export function getAdsSnapshot(): Record<string, AdZone[]> {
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
 * whole tree), but not twice for the same node — unless `again` is set, which
 * is the retry for a zone that answered with nothing.
 */
export function ensureZoneScript(zone: AdZone, container: Element, again = false): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!again && injectedInto.get(container) === zone.key) return Promise.resolve();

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

const hilltopSpent = new Set<string>();
let hilltopUsed = 0;

/** Zones this document has left to spend on the second provider. */
export function hilltopLeft(): number {
  return Math.max(0, hilltopPerPage - hilltopUsed);
}

/**
 * Picks the next HilltopAds zone for a page. `seed` is the slot's own hash, so a
 * page spends a different zone in each of its slots and the six are shared out
 * over the site instead of the first one taking every impression.
 */
export function pickHilltopZone(seed: number): AdZone | undefined {
  if (typeof document === 'undefined') return undefined;
  if (!hilltopEnabled || hilltopLeft() === 0) return undefined;

  const free = hilltopZones.filter((zone) => !hilltopSpent.has(zone.key));
  if (free.length === 0) return undefined;

  const zone = free[Math.abs(seed) % free.length];
  hilltopSpent.add(zone.key);
  hilltopUsed += 1;
  return zone;
}

/**
 * Pastes one zone where the ad belongs. The vendor's loader inserts itself
 * before `document.currentScript`, so the snippet must run as an inline script
 * inside the slot: an appended external script has no position to inherit.
 */
export function injectHilltopZone(zone: AdZone, host: Element): void {
  if (typeof document === 'undefined') return;
  if (host.querySelector(`script[data-huda-hilltop="${zone.key}"]`)) return;

  const script = document.createElement('script');
  script.setAttribute('data-huda-hilltop', zone.key);
  script.textContent = hilltopSnippet(zone.src);
  host.appendChild(script);
}
