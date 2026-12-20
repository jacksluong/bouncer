import { describe, expect, it } from 'vitest';
import { Challenge, typedChar, randomLetters } from '../src/shared/challenge';
import { dayKey, dayKeyFor, effectiveResetHour, nextReset, nextResetFor } from '../src/shared/day';
import { hostMatches, normalizeDomain, originPatterns, siteForHost } from '../src/shared/domain';
import { isExempt, isHome, onDocumentLoad, onInPageChange, REWRITE_GRACE_MS } from '../src/shared/exemption';
import { badgeMinutes, formatDuration, formatHour } from '../src/shared/format';
import { pageIdentity } from '../src/shared/identity';
import { applyBeat, applyLock, applyUnlock, BEAT_GAP_MS, emptyLedger, getDay, prune, siteStatus } from '../src/shared/ledger';
import {
  isLoosening,
  looseningReasons,
  newSite,
  sanitizeSettings,
  seedSettings,
  settleResetHour,
  withResetHour,
} from '../src/shared/settings';
import type { Settings, Site } from '../src/shared/types';

// Local time, America/New_York.
const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();
const MIN = 60_000;

function settingsWith(site: Partial<Site> = {}, rest: Partial<Settings> = {}): Settings {
  return {
    sites: [{ ...newSite('reddit.com'), ...site }],
    resetHour: 4,
    pendingResetHour: null,
    stringLength: 50,
    ...rest,
  };
}

describe('domain', () => {
  it('normalizes user input', () => {
    expect(normalizeDomain(' https://www.Reddit.com/r/all?x=1 ')).toBe('reddit.com');
    expect(normalizeDomain('old.reddit.com')).toBe('old.reddit.com');
    expect(normalizeDomain('youtube.com:443')).toBe('youtube.com');
    expect(normalizeDomain('localhost')).toBeNull();
    expect(normalizeDomain('not a domain')).toBeNull();
    expect(normalizeDomain('')).toBeNull();
  });

  it('covers subdomains but not lookalikes', () => {
    expect(hostMatches('reddit.com', 'reddit.com')).toBe(true);
    expect(hostMatches('old.Reddit.com', 'reddit.com')).toBe(true);
    expect(hostMatches('notreddit.com', 'reddit.com')).toBe(false);
    expect(hostMatches('reddit.com.evil.com', 'reddit.com')).toBe(false);
  });

  it('picks the most specific site', () => {
    const sites = [newSite('youtube.com'), newSite('music.youtube.com')];
    expect(siteForHost(sites, 'music.youtube.com')?.domain).toBe('music.youtube.com');
    expect(siteForHost(sites, 'm.youtube.com')?.domain).toBe('youtube.com');
    expect(siteForHost(sites, 'example.com')).toBeNull();
  });

  it('builds match patterns', () => {
    expect(originPatterns('reddit.com')).toEqual(['*://*.reddit.com/*']);
  });
});

describe('identity', () => {
  it('uses path and query and ignores the hash', () => {
    expect(pageIdentity(new URL('https://www.youtube.com/watch?v=A#t=3'))).toBe('/watch?v=A');
    expect(pageIdentity(new URL('https://www.youtube.com/watch?v=B'))).not.toBe('/watch?v=A');
    expect(pageIdentity(new URL('https://www.reddit.com/r/x/comments/1/t/'))).toBe('/r/x/comments/1/t');
    expect(pageIdentity(new URL('https://www.reddit.com/'))).toBe('/');
  });
});

describe('day', () => {
  it('starts the day at the reset hour', () => {
    expect(dayKey(at(2026, 12, 20, 3, 59), 4)).toBe('2026-12-19');
    expect(dayKey(at(2026, 12, 20, 4, 0), 4)).toBe('2026-12-20');
    expect(dayKey(at(2026, 1, 1, 0, 30), 4)).toBe('2025-12-31');
    expect(dayKey(at(2026, 12, 20, 0, 0), 0)).toBe('2026-12-20');
  });

  it('finds the next reset', () => {
    expect(nextReset(at(2026, 12, 20, 3, 0), 4)).toBe(at(2026, 12, 20, 4));
    expect(nextReset(at(2026, 12, 20, 4, 0), 4)).toBe(at(2026, 12, 21, 4));
    expect(nextReset(at(2026, 12, 31, 23, 0), 4)).toBe(at(2027, 1, 1, 4));
  });

  it('keeps wall-clock hours across daylight saving changes', () => {
    // Clocks move forward on 2026-03-08 in New York.
    expect(nextReset(at(2026, 3, 7, 12), 4)).toBe(at(2026, 3, 8, 4));
    expect(dayKey(at(2026, 3, 8, 3, 30), 4)).toBe('2026-03-07');
    expect(dayKey(at(2026, 3, 8, 4, 30), 4)).toBe('2026-03-08');
  });

  it('applies a pending earlier hour at the next reset', () => {
    const now = at(2026, 12, 19, 23);
    const s = withResetHour(settingsWith(), 2, now);
    expect(s.pendingResetHour).toEqual({ hour: 2, effectiveAt: at(2026, 12, 20, 4) });
    expect(effectiveResetHour(s, now)).toBe(4);
    expect(dayKeyFor(s, now)).toBe('2026-12-19');
    expect(dayKeyFor(s, at(2026, 12, 20, 2, 30))).toBe('2026-12-19');
    expect(nextResetFor(s, now)).toBe(at(2026, 12, 20, 4));
    expect(dayKeyFor(s, at(2026, 12, 20, 4))).toBe('2026-12-20');
    expect(nextResetFor(s, at(2026, 12, 20, 4))).toBe(at(2026, 12, 21, 2));
  });

  it('stretches the day for a pending later hour and never resets early', () => {
    const now = at(2026, 12, 19, 23);
    const s = withResetHour(settingsWith(), 6, now);
    expect(dayKeyFor(s, now)).toBe('2026-12-19');
    expect(dayKeyFor(s, at(2026, 12, 20, 5))).toBe('2026-12-19');
    expect(dayKeyFor(s, at(2026, 12, 20, 6))).toBe('2026-12-20');
    expect(nextResetFor(s, now)).toBe(at(2026, 12, 20, 6));
  });

  it('does not reset when the hour is set to the current hour', () => {
    const now = at(2026, 12, 20, 15, 30);
    const s = withResetHour(settingsWith(), 15, now);
    expect(dayKeyFor(s, now)).toBe(dayKeyFor(settingsWith(), now));
    expect(dayKeyFor(s, at(2026, 12, 20, 23))).toBe('2026-12-20');
    expect(nextResetFor(s, now)).toBe(at(2026, 12, 21, 15));
  });

  it('settles and clears pending hours', () => {
    const now = at(2026, 12, 19, 23);
    const s = withResetHour(settingsWith(), 2, now);
    expect(settleResetHour(s, now)).toBe(s);
    expect(settleResetHour(s, at(2026, 12, 20, 4))).toMatchObject({ resetHour: 2, pendingResetHour: null });
    expect(withResetHour(s, 4, now).pendingResetHour).toBeNull();
  });
});

describe('ledger', () => {
  const t0 = at(2026, 12, 20, 12);

  it('counts continuous beats once, however many tabs send them', () => {
    const s = settingsWith();
    const l = emptyLedger();
    applyBeat(l, s, 'reddit.com', t0, false);
    applyBeat(l, s, 'reddit.com', t0 + 500, false);
    applyBeat(l, s, 'reddit.com', t0 + 1000, false);
    applyBeat(l, s, 'reddit.com', t0 + 1000, false);
    applyBeat(l, s, 'reddit.com', t0 + 2000, false);
    expect(getDay(l, '2026-12-20', 'reddit.com').countedMs).toBe(2000);
  });

  it('skips gaps longer than the limit, such as sleep', () => {
    const s = settingsWith();
    const l = emptyLedger();
    applyBeat(l, s, 'reddit.com', t0, false);
    applyBeat(l, s, 'reddit.com', t0 + BEAT_GAP_MS + 1, false);
    expect(getDay(l, '2026-12-20', 'reddit.com').countedMs).toBe(0);
    applyBeat(l, s, 'reddit.com', t0 + BEAT_GAP_MS + 1001, false);
    expect(getDay(l, '2026-12-20', 'reddit.com').countedMs).toBe(1000);
  });

  it('ends a span on stop', () => {
    const s = settingsWith();
    const l = emptyLedger();
    applyBeat(l, s, 'reddit.com', t0, false);
    applyBeat(l, s, 'reddit.com', t0 + 800, true);
    applyBeat(l, s, 'reddit.com', t0 + 3000, false);
    applyBeat(l, s, 'reddit.com', t0 + 4000, false);
    expect(getDay(l, '2026-12-20', 'reddit.com').countedMs).toBe(1800);
  });

  it('is open until the limit is spent', () => {
    const s = settingsWith({ limitMin: 1 });
    const site = s.sites[0] as Site;
    const l = emptyLedger();
    expect(siteStatus(site, s, l, t0)).toMatchObject({ state: 'open', leftMs: MIN });
    l.days['2026-12-20'] = { 'reddit.com': { countedMs: MIN - 1, unlocks: 0 } };
    expect(siteStatus(site, s, l, t0).state).toBe('open');
    l.days['2026-12-20'] = { 'reddit.com': { countedMs: MIN, unlocks: 0 } };
    expect(siteStatus(site, s, l, t0)).toMatchObject({ state: 'locked', leftMs: 0, unlocksLeft: 3 });
  });

  it('is always locked with a limit of 0', () => {
    const s = settingsWith({ limitMin: 0 });
    expect(siteStatus(s.sites[0] as Site, s, emptyLedger(), t0).state).toBe('locked');
  });

  it('unlocks on the wall clock and caps unlocks per day', () => {
    const s = settingsWith({ limitMin: 0, unlockMin: 5, maxUnlocks: 2 });
    const site = s.sites[0] as Site;
    const l = emptyLedger();
    expect(applyUnlock(l, s, site, t0)).toBe(true);
    expect(siteStatus(site, s, l, t0 + MIN)).toMatchObject({ state: 'unlocked', leftMs: 4 * MIN, unlocksLeft: 1 });
    expect(applyUnlock(l, s, site, t0 + MIN)).toBe(false);
    expect(siteStatus(site, s, l, t0 + 5 * MIN).state).toBe('locked');
    expect(applyUnlock(l, s, site, t0 + 5 * MIN)).toBe(true);
    expect(applyUnlock(l, s, site, t0 + 11 * MIN)).toBe(false);
    expect(siteStatus(site, s, l, t0 + 11 * MIN)).toMatchObject({ state: 'locked', unlocksLeft: 0 });
  });

  it('locks again on request and keeps the unlock spent', () => {
    const s = settingsWith({ limitMin: 0, unlockMin: 5, maxUnlocks: 2 });
    const site = s.sites[0] as Site;
    const l = emptyLedger();
    expect(applyLock(l, 'reddit.com', t0)).toBe(false);
    applyUnlock(l, s, site, t0);
    expect(applyLock(l, 'reddit.com', t0 + MIN)).toBe(true);
    expect(siteStatus(site, s, l, t0 + MIN)).toMatchObject({ state: 'locked', unlocksLeft: 1 });
  });

  it('resets counters at the day boundary and keeps a running unlock', () => {
    const s = settingsWith({ limitMin: 1, unlockMin: 30, maxUnlocks: 1 });
    const site = s.sites[0] as Site;
    const l = emptyLedger();
    const late = at(2026, 12, 21, 3, 50);
    l.days['2026-12-20'] = { 'reddit.com': { countedMs: MIN, unlocks: 0 } };
    expect(applyUnlock(l, s, site, late)).toBe(true);
    const after = at(2026, 12, 21, 4, 5);
    expect(siteStatus(site, s, l, after)).toMatchObject({ state: 'unlocked', unlocksLeft: 1 });
    expect(getDay(l, '2026-12-21', 'reddit.com').countedMs).toBe(0);
    expect(siteStatus(site, s, l, at(2026, 12, 21, 4, 21))).toMatchObject({ state: 'open', leftMs: MIN });
  });

  it('prunes old days and removed sites', () => {
    const s = settingsWith();
    const l = emptyLedger();
    for (let d = 1; d <= 31; d++) l.days['2026-10-' + String(d).padStart(2, '0')] = {};
    l.days['2026-11-01'] = {};
    l.live['gone.com'] = { countedBeat: null, unlockedUntil: 0 };
    l.live['reddit.com'] = { countedBeat: null, unlockedUntil: 0 };
    prune(l, s);
    expect(Object.keys(l.days)).toHaveLength(30);
    expect(l.days['2026-10-01']).toBeUndefined();
    expect(l.days['2026-11-01']).toBeDefined();
    expect(Object.keys(l.live)).toEqual(['reddit.com']);
  });
});

describe('settings', () => {
  it('seeds the agreed starting values', () => {
    const s = seedSettings();
    expect(s.sites).toEqual([
      { domain: 'reddit.com', limitMin: 0, unlockMin: 5, maxUnlocks: 3, exemption: true, allowNav: false },
      { domain: 'youtube.com', limitMin: 10, unlockMin: 10, maxUnlocks: 2, exemption: true, allowNav: false },
    ]);
    expect(newSite('x.com')).toEqual({ domain: 'x.com', limitMin: 15, unlockMin: 5, maxUnlocks: 3, exemption: false, allowNav: false });
    expect(s.resetHour).toBe(4);
    expect(s.stringLength).toBe(40);
  });

  it('sanitizes bad input', () => {
    const s = sanitizeSettings({
      sites: [
        { domain: 'WWW.Reddit.com', limitMin: -5, unlockMin: 0, maxUnlocks: 1.6, exemption: true, allowNav: true },
        { domain: 'reddit.com' } as Site,
        { domain: 'nope' } as Site,
      ],
      resetHour: 99,
      stringLength: 1,
    } as Partial<Settings>);
    expect(s.sites).toEqual([
      { domain: 'reddit.com', limitMin: 0, unlockMin: 1, maxUnlocks: 1, exemption: true, allowNav: true },
    ]);
    expect(s.resetHour).toBe(23);
    expect(s.stringLength).toBe(30);
    expect(sanitizeSettings(null).sites).toEqual([]);
  });

  it('snaps numbers down to the offered options', () => {
    const s = sanitizeSettings({
      sites: [{ domain: 'reddit.com', limitMin: 45, unlockMin: 12, maxUnlocks: 99 } as Site],
      stringLength: 55,
    });
    expect(s.sites[0]).toMatchObject({ limitMin: 30, unlockMin: 10, maxUnlocks: 5 });
    expect(s.stringLength).toBe(50);
    expect(sanitizeSettings({ sites: [{ domain: 'reddit.com' } as Site] }).sites[0]).toEqual(newSite('reddit.com'));
  });

  it('reads settings saved by the first version', () => {
    const old = { domain: 'reddit.com', limitMin: 0, unlockMin: 5, maxUnlocks: 3, exemption: true, gated: ['/', '/r/*'] };
    expect(sanitizeSettings({ sites: [old as unknown as Site], stringLength: 50 }).sites).toEqual([
      { domain: 'reddit.com', limitMin: 0, unlockMin: 5, maxUnlocks: 3, exemption: true, allowNav: false },
    ]);
  });

  it('allows navigation only with the exemption', () => {
    const s = sanitizeSettings({ sites: [{ ...newSite('reddit.com'), exemption: false, allowNav: true }] });
    expect(s.sites[0]?.allowNav).toBe(false);
  });

  it('lets tightening through', () => {
    const prev = settingsWith({ limitMin: 15, unlockMin: 5, maxUnlocks: 3, exemption: true, allowNav: true });
    const tighter = settingsWith(
      { limitMin: 10, unlockMin: 3, maxUnlocks: 2, exemption: false, allowNav: false },
      { stringLength: 60 },
    );
    tighter.sites.push(newSite('youtube.com'));
    expect(isLoosening(prev, tighter)).toBe(false);
    expect(isLoosening(prev, prev)).toBe(false);
  });

  it('flags every kind of loosening', () => {
    const prev = settingsWith({ limitMin: 15, unlockMin: 5, maxUnlocks: 3, exemption: false, allowNav: false });
    const one = (site: Partial<Site>, rest: Partial<Settings> = {}) =>
      looseningReasons(prev, settingsWith({ ...prev.sites[0], ...site }, rest));
    expect(one({ limitMin: 20 })).toHaveLength(1);
    expect(one({ unlockMin: 10 })).toHaveLength(1);
    expect(one({ maxUnlocks: 4 })).toHaveLength(1);
    expect(one({ exemption: true })).toHaveLength(1);
    expect(one({ exemption: true, allowNav: true })).toHaveLength(2);
    expect(one({}, { stringLength: 40 })).toHaveLength(1);
    expect(looseningReasons(prev, { ...prev, sites: [] })).toEqual(['Removes reddit.com']);
    expect(isLoosening(prev, withResetHour(prev, 5, at(2026, 12, 20, 12)))).toBe(true);
  });
});

describe('exemption', () => {
  const site: Site = { ...newSite('reddit.com'), exemption: true };
  const roaming: Site = { ...site, allowNav: true };
  const thread = '/r/x/comments/1/title';
  const other = '/r/x/comments/2/other';
  const load = (
    path: string,
    navType: 'navigate' | 'reload' | 'back_forward',
    fromSameSite: boolean,
    fromIdentity: string | null = null,
  ) => ({ identity: path, path, navType, fromSameSite, fromIdentity });
  const move = (from: string, to: string, replaced = false, msSinceLoad = 60_000) => ({
    oldIdentity: from,
    newIdentity: to,
    newPath: to.split('?')[0] as string,
    replaced,
    msSinceLoad,
  });

  it('knows the home page', () => {
    expect(isHome('/')).toBe(true);
    expect(isHome('')).toBe(true);
    expect(isHome('//')).toBe(true);
    expect(isHome('/r/all')).toBe(false);
  });

  it('exempts a non-home page that starts the visit', () => {
    const state = onDocumentLoad(null, site, load(thread, 'navigate', false));
    expect(isExempt(site, state, thread, thread)).toBe(true);
    const listing = onDocumentLoad(null, site, load('/r/x', 'navigate', false));
    expect(isExempt(site, listing, '/r/x', '/r/x')).toBe(true);
  });

  it('never exempts the home page', () => {
    const state = onDocumentLoad(null, site, load('/', 'navigate', false));
    expect(isExempt(site, state, '/', '/')).toBe(false);
    expect(isExempt(site, { entries: ['/?feed=home'] }, '/?feed=home', '/')).toBe(false);
  });

  it('does not exempt pages reached from the same site', () => {
    const newTab = onDocumentLoad(null, site, load(thread, 'navigate', true, other));
    expect(isExempt(site, newTab, thread, thread)).toBe(false);
  });

  it('ends on in-page moves and returns for the entry page', () => {
    let state = onDocumentLoad(null, site, load(thread, 'navigate', false));
    state = onInPageChange(state, site, move(thread, other));
    expect(isExempt(site, state, other, other)).toBe(false);
    expect(isExempt(site, state, thread, thread)).toBe(true);
  });

  it('keeps the exemption on reload of the entry page only', () => {
    const state = onDocumentLoad(null, site, load(thread, 'navigate', false));
    expect(isExempt(site, onDocumentLoad(state, site, load(thread, 'reload', false)), thread, thread)).toBe(true);
    expect(isExempt(site, onDocumentLoad(state, site, load(other, 'reload', false)), other, other)).toBe(false);
    expect(isExempt(site, onDocumentLoad(state, site, load(other, 'back_forward', false)), other, other)).toBe(false);
  });

  it('treats a restored tab with no stored state as a new visit', () => {
    expect(isExempt(site, onDocumentLoad(null, site, load(thread, 'reload', false)), thread, thread)).toBe(true);
    expect(isExempt(site, onDocumentLoad(null, site, load('/', 'back_forward', false)), '/', '/')).toBe(false);
  });

  it('follows an address rewrite right after load', () => {
    const shared = thread + '?utm_source=share';
    const entry = { entries: [shared] };
    const early = onInPageChange(entry, site, move(shared, thread, true, 500));
    expect(isExempt(site, early, thread, thread)).toBe(true);
    const late = onInPageChange(entry, site, move(shared, thread, true, REWRITE_GRACE_MS + 1));
    expect(isExempt(site, late, thread, thread)).toBe(false);
    const pushed = onInPageChange(entry, site, move(shared, thread, false, 500));
    expect(isExempt(site, pushed, thread, thread)).toBe(false);
    const toFeed = onInPageChange(entry, site, move(shared, '/', true, 500));
    expect(isExempt(site, toFeed, '/', '/')).toBe(false);
  });

  it('is off when the site setting is off', () => {
    const off = { ...site, exemption: false };
    const state = onDocumentLoad(null, off, load(thread, 'navigate', false));
    expect(isExempt(off, state, thread, thread)).toBe(false);
    expect(isExempt(site, state, thread, thread)).toBe(true);
  });

  it('follows in-page moves when navigation is allowed', () => {
    let state = onDocumentLoad(null, roaming, load(thread, 'navigate', false));
    state = onInPageChange(state, roaming, move(thread, other));
    state = onInPageChange(state, roaming, move(other, '/r/x'));
    expect(isExempt(roaming, state, other, other)).toBe(true);
    expect(isExempt(roaming, state, '/r/x', '/r/x')).toBe(true);
  });

  it('follows page loads from an exempt page when navigation is allowed', () => {
    const start = onDocumentLoad(null, roaming, load(thread, 'navigate', false));
    const next = onDocumentLoad(start, roaming, load(other, 'navigate', true, thread));
    expect(isExempt(roaming, next, other, other)).toBe(true);
    const strict = onDocumentLoad(start, site, load(other, 'navigate', true, thread));
    expect(isExempt(site, strict, other, other)).toBe(false);
    const newTab = onDocumentLoad(null, roaming, load(other, 'navigate', true, thread));
    expect(isExempt(roaming, newTab, other, other)).toBe(false);
  });

  it('stops at the home page when navigation is allowed', () => {
    let state = onDocumentLoad(null, roaming, load(thread, 'navigate', false));
    state = onInPageChange(state, roaming, move(thread, '/'));
    expect(isExempt(roaming, state, '/', '/')).toBe(false);
    state = onInPageChange(state, roaming, move('/', other));
    expect(isExempt(roaming, state, other, other)).toBe(false);
    expect(isExempt(roaming, state, thread, thread)).toBe(true);
    const fromHome = onDocumentLoad(state, roaming, load(other, 'navigate', true, '/'));
    expect(isExempt(roaming, fromHome, other, other)).toBe(false);
  });
});

describe('challenge', () => {
  it('generates lowercase letters of the right length', () => {
    const s = randomLetters(500);
    expect(s).toMatch(/^[a-z]{500}$/);
    expect(new Set(s).size).toBeGreaterThan(20);
  });

  it('advances, finishes, and fails', () => {
    const strings = ['abc', 'xyz'];
    const c = new Challenge(3, () => strings.shift() as string);
    expect(c.press('a')).toBe('advance');
    expect(c.press('b')).toBe('advance');
    expect(c.press('x')).toBe('fail');
    c.reset();
    expect(c.target).toBe('xyz');
    expect(c.pos).toBe(0);
    expect(c.press('x')).toBe('advance');
    expect(c.press('y')).toBe('advance');
    expect(c.press('z')).toBe('done');
  });

  it('reads typed characters and ignores shortcuts and modifiers', () => {
    const k = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean }> = {}) => ({ key, metaKey: false, ctrlKey: false, ...mods });
    expect(typedChar(k('a'))).toBe('a');
    expect(typedChar(k('A'))).toBe('a');
    expect(typedChar(k(' '))).toBe(' ');
    expect(typedChar(k('1'))).toBe('1');
    expect(typedChar(k('Shift'))).toBeNull();
    expect(typedChar(k('Tab'))).toBeNull();
    expect(typedChar(k('w', { metaKey: true }))).toBeNull();
    expect(typedChar(k('r', { ctrlKey: true }))).toBeNull();
  });
});

describe('format', () => {
  it('formats hours, durations, and the badge', () => {
    expect(formatHour(0)).toBe('12:00 am');
    expect(formatHour(4)).toBe('4:00 am');
    expect(formatHour(12)).toBe('12:00 pm');
    expect(formatHour(23)).toBe('11:00 pm');
    expect(formatDuration(45_000)).toBe('45 s');
    expect(formatDuration(12 * MIN)).toBe('12 min');
    expect(formatDuration(65 * MIN)).toBe('1 h 5 min');
    expect(formatDuration(120 * MIN)).toBe('2 h');
    expect(badgeMinutes(0)).toBe('0');
    expect(badgeMinutes(1)).toBe('1');
    expect(badgeMinutes(MIN)).toBe('1');
    expect(badgeMinutes(MIN + 1)).toBe('2');
  });
});
