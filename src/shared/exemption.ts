import type { Site } from './types';

// Exempt pages in this tab. Stored per tab.
export interface TabState {
  entries: string[];
}

export type NavType = 'navigate' | 'reload' | 'back_forward';

// A URL rewrite this soon after load is the site tidying the address, such as dropping share parameters.
export const REWRITE_GRACE_MS = 10_000;
const MAX_ENTRIES = 200;

export function isHome(path: string): boolean {
  return path.replace(/\/+$/, '') === '';
}

function withEntry(state: TabState, identity: string): TabState {
  if (state.entries.includes(identity)) return state;
  return { entries: [...state.entries, identity].slice(-MAX_ENTRIES) };
}

export interface LoadInfo {
  identity: string;
  path: string;
  navType: NavType;
  // The previous page was on the same site.
  fromSameSite: boolean;
  // Identity of the previous page when it was on the same site.
  fromIdentity: string | null;
}

// Runs once per full page load. prev is null when the tab has no stored state.
export function onDocumentLoad(prev: TabState | null, site: Site, load: LoadInfo): TabState {
  const state = prev ?? { entries: [] };
  if (isHome(load.path)) return state;
  const startsVisit = load.navType === 'navigate' ? !load.fromSameSite : prev === null;
  const followsExempt =
    site.allowNav && load.navType === 'navigate' && load.fromIdentity !== null && state.entries.includes(load.fromIdentity);
  if (!startsVisit && !followsExempt) return state;
  return withEntry(state, load.identity);
}

export interface RewriteInfo {
  oldIdentity: string;
  newIdentity: string;
  newPath: string;
  // The history entry was replaced, as opposed to a new one being pushed.
  replaced: boolean;
  msSinceLoad: number;
}

// Runs when the URL changes without a page load.
export function onInPageChange(state: TabState, site: Site, change: RewriteInfo): TabState {
  const tidied = change.replaced && change.msSinceLoad <= REWRITE_GRACE_MS;
  if (!tidied && !site.allowNav) return state;
  if (!state.entries.includes(change.oldIdentity) || isHome(change.newPath)) return state;
  return withEntry(state, change.newIdentity);
}

export function isExempt(site: Site, state: TabState, identity: string, path: string): boolean {
  return site.exemption && state.entries.includes(identity) && !isHome(path);
}
