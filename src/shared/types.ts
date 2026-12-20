export interface Site {
  domain: string;
  // Minutes of counted time per day. 0 means always locked.
  limitMin: number;
  unlockMin: number;
  maxUnlocks: number;
  // Pages other than the home page are exempt when they start a visit.
  exemption: boolean;
  // Pages reached from an exempt page are exempt too.
  allowNav: boolean;
}

export interface PendingResetHour {
  hour: number;
  effectiveAt: number;
}

export interface Settings {
  sites: Site[];
  resetHour: number;
  pendingResetHour: PendingResetHour | null;
  stringLength: number;
}

export interface SiteDay {
  countedMs: number;
  unlocks: number;
}

export interface SiteLive {
  countedBeat: number | null;
  unlockedUntil: number;
}

export interface Ledger {
  // Day key, then domain.
  days: Record<string, Record<string, SiteDay>>;
  live: Record<string, SiteLive>;
}

export type Message =
  | { type: 'init' }
  | { type: 'beat'; domain: string; stop: boolean }
  | { type: 'unlock'; domain: string }
  | { type: 'lock'; domain: string }
  | { type: 'saveSettings'; settings: Settings }
  | { type: 'badge'; text: string }
  | { type: 'closeTab' }
  | { type: 'sync' };
