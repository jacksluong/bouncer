import type { Settings } from './types';

type ResetConfig = Pick<Settings, 'resetHour' | 'pendingResetHour'>;

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

// The day a moment belongs to, in local time, when days start at resetHour.
export function dayKey(now: number, resetHour: number): string {
  const d = new Date(now);
  if (d.getHours() < resetHour) d.setDate(d.getDate() - 1);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// The first moment after now when the local clock reads resetHour:00.
export function nextReset(now: number, resetHour: number): number {
  const d = new Date(now);
  d.setHours(resetHour, 0, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function effectiveResetHour(config: ResetConfig, now: number): number {
  const pending = config.pendingResetHour;
  return pending && now >= pending.effectiveAt ? pending.hour : config.resetHour;
}

// The hour the user last chose, whether or not it is in effect yet.
export function targetResetHour(config: ResetConfig): number {
  return config.pendingResetHour ? config.pendingResetHour.hour : config.resetHour;
}

export function dayKeyFor(config: ResetConfig, now: number): string {
  return dayKey(now, effectiveResetHour(config, now));
}

// When the day key next changes. A pending later hour can stretch the current day.
export function nextResetFor(config: ResetConfig, now: number): number {
  let t = nextReset(now, effectiveResetHour(config, now));
  if (dayKeyFor(config, t) === dayKeyFor(config, now)) t = nextReset(t, effectiveResetHour(config, t));
  return t;
}
