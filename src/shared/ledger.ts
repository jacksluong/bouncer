import { dayKeyFor } from './day';
import type { Ledger, Settings, Site, SiteDay, SiteLive } from './types';

// Longest pause between two beats that still counts as continuous use.
export const BEAT_GAP_MS = 10_000;
export const KEEP_DAYS = 30;

export function emptyLedger(): Ledger {
  return { days: {}, live: {} };
}

export function getDay(ledger: Ledger, key: string, domain: string): SiteDay {
  return ledger.days[key]?.[domain] ?? { countedMs: 0, unlocks: 0 };
}

export function getLive(ledger: Ledger, domain: string): SiteLive {
  return ledger.live[domain] ?? { countedBeat: null, unlockedUntil: 0 };
}

function editDay(ledger: Ledger, key: string, domain: string): SiteDay {
  const day = (ledger.days[key] ??= {});
  return (day[domain] ??= { countedMs: 0, unlocks: 0 });
}

function editLive(ledger: Ledger, domain: string): SiteLive {
  return (ledger.live[domain] ??= { countedBeat: null, unlockedUntil: 0 });
}

export interface SiteStatus {
  state: 'open' | 'unlocked' | 'locked';
  // Time until the gate appears. 0 when locked.
  leftMs: number;
  unlocksLeft: number;
  unlockedUntil: number;
}

export function siteStatus(site: Site, settings: Settings, ledger: Ledger, now: number): SiteStatus {
  const day = getDay(ledger, dayKeyFor(settings, now), site.domain);
  const live = getLive(ledger, site.domain);
  const limitMs = site.limitMin * 60_000;
  const base = {
    unlocksLeft: Math.max(0, site.maxUnlocks - day.unlocks),
    unlockedUntil: live.unlockedUntil,
  };
  if (live.unlockedUntil > now) return { ...base, state: 'unlocked', leftMs: live.unlockedUntil - now };
  if (day.countedMs < limitMs) return { ...base, state: 'open', leftMs: limitMs - day.countedMs };
  return { ...base, state: 'locked', leftMs: 0 };
}

// Adds the time since the last beat. Mutates the ledger.
export function applyBeat(ledger: Ledger, settings: Settings, domain: string, now: number, stop: boolean): void {
  const live = editLive(ledger, domain);
  const last = live.countedBeat;
  if (last != null && now > last && now - last <= BEAT_GAP_MS) {
    editDay(ledger, dayKeyFor(settings, now), domain).countedMs += now - last;
  }
  live.countedBeat = stop ? null : now;
}

// Starts an unlock when the site is locked and unlocks remain. Mutates the ledger.
export function applyUnlock(ledger: Ledger, settings: Settings, site: Site, now: number): boolean {
  const status = siteStatus(site, settings, ledger, now);
  if (status.state !== 'locked' || status.unlocksLeft <= 0) return false;
  editDay(ledger, dayKeyFor(settings, now), site.domain).unlocks += 1;
  editLive(ledger, site.domain).unlockedUntil = now + site.unlockMin * 60_000;
  return true;
}

// Ends a running unlock. Mutates the ledger.
export function applyLock(ledger: Ledger, domain: string, now: number): boolean {
  if (getLive(ledger, domain).unlockedUntil <= now) return false;
  editLive(ledger, domain).unlockedUntil = 0;
  return true;
}

// Drops old days and state for removed sites. Mutates the ledger.
export function prune(ledger: Ledger, settings: Settings): void {
  const keys = Object.keys(ledger.days).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete ledger.days[key];
  const domains = new Set(settings.sites.map((s) => s.domain));
  for (const domain of Object.keys(ledger.live)) {
    if (!domains.has(domain)) delete ledger.live[domain];
  }
}
