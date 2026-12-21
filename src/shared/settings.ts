import { effectiveResetHour, nextResetFor, targetResetHour } from './day';
import { normalizeDomain } from './domain';
import type { Settings, Site } from './types';

export const DEFAULT_RESET_HOUR = 4;
export const DEFAULT_STRING_LENGTH = 50;
export const LIMIT_OPTIONS = [0, 5, 10, 15, 20, 30, 60];
export const UNLOCK_OPTIONS = [1, 3, 5, 10, 15, 20];
export const MAX_UNLOCKS_OPTIONS = [0, 1, 2, 3, 4, 5];
export const STRING_LENGTH_OPTIONS = [30, 40, 50, 60];

export function newSite(domain: string): Site {
  return { domain, limitMin: 15, unlockMin: 5, maxUnlocks: 3, exemption: false, allowNav: false };
}

export function seedSettings(): Settings {
  return {
    sites: [
      { domain: 'reddit.com', limitMin: 0, unlockMin: 5, maxUnlocks: 3, exemption: true, allowNav: false },
      { domain: 'youtube.com', limitMin: 10, unlockMin: 10, maxUnlocks: 2, exemption: true, allowNav: false },
    ],
    resetHour: DEFAULT_RESET_HOUR,
    pendingResetHour: null,
    stringLength: DEFAULT_STRING_LENGTH,
  };
}

function int(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// The largest option that is not above the value.
function pick(value: unknown, options: number[], fallback: number): number {
  const n = Number(value);
  if (value == null || !Number.isFinite(n)) return fallback;
  let best = options[0] as number;
  for (const option of options) if (option <= n) best = option;
  return best;
}

export function sanitizeSite(raw: Partial<Site>): Site | null {
  const domain = normalizeDomain(String(raw.domain ?? ''));
  if (domain === null) return null;
  const base = newSite(domain);
  const exemption = raw.exemption === true;
  return {
    domain,
    limitMin: pick(raw.limitMin, LIMIT_OPTIONS, base.limitMin),
    unlockMin: pick(raw.unlockMin, UNLOCK_OPTIONS, base.unlockMin),
    maxUnlocks: pick(raw.maxUnlocks, MAX_UNLOCKS_OPTIONS, base.maxUnlocks),
    exemption,
    allowNav: exemption && raw.allowNav === true,
  };
}

export function sanitizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const sites: Site[] = [];
  for (const rawSite of Array.isArray(raw?.sites) ? raw.sites : []) {
    const site = sanitizeSite(rawSite ?? {});
    if (site && !sites.some((s) => s.domain === site.domain)) sites.push(site);
  }
  const pending = raw?.pendingResetHour;
  return {
    sites,
    resetHour: int(raw?.resetHour, 0, 23, DEFAULT_RESET_HOUR),
    pendingResetHour:
      pending && Number.isFinite(pending.effectiveAt)
        ? { hour: int(pending.hour, 0, 23, DEFAULT_RESET_HOUR), effectiveAt: pending.effectiveAt }
        : null,
    stringLength: pick(raw?.stringLength, STRING_LENGTH_OPTIONS, DEFAULT_STRING_LENGTH),
  };
}

// Makes a pending reset hour the current one once its time has come.
export function settleResetHour(settings: Settings, now: number): Settings {
  const pending = settings.pendingResetHour;
  if (!pending || now < pending.effectiveAt) return settings;
  return { ...settings, resetHour: pending.hour, pendingResetHour: null };
}

// A new reset hour waits for the next reset, so a change never resets the day early.
export function withResetHour(settings: Settings, hour: number, now: number): Settings {
  const current = effectiveResetHour(settings, now);
  const settled = { ...settings, resetHour: current, pendingResetHour: null };
  if (hour === current) return settled;
  return { ...settled, pendingResetHour: { hour, effectiveAt: nextResetFor(settled, now) } };
}

// Reasons why next is looser than prev. Empty when the change only tightens.
export function looseningReasons(prev: Settings, next: Settings): string[] {
  const reasons: string[] = [];
  for (const before of prev.sites) {
    const after = next.sites.find((s) => s.domain === before.domain);
    if (!after) {
      reasons.push('Removes ' + before.domain);
      continue;
    }
    if (after.limitMin > before.limitMin) reasons.push('Raises the daily limit for ' + before.domain);
    if (after.unlockMin > before.unlockMin) reasons.push('Lengthens unlocks for ' + before.domain);
    if (after.maxUnlocks > before.maxUnlocks) reasons.push('Adds unlocks for ' + before.domain);
    if (after.exemption && !before.exemption) reasons.push('Exempts non-home pages on ' + before.domain);
    if (after.allowNav && !before.allowNav) reasons.push('Allows navigation within ' + before.domain);
  }
  if (next.stringLength < prev.stringLength) reasons.push('Shortens the challenge');
  if (targetResetHour(next) !== targetResetHour(prev)) reasons.push('Changes the reset hour');
  return reasons;
}

export function isLoosening(prev: Settings, next: Settings): boolean {
  return looseningReasons(prev, next).length > 0;
}
