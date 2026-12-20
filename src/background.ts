import { originPatterns, siteForHost, urlOnSite } from './shared/domain';
import { applyBeat, applyLock, applyUnlock, emptyLedger, KEEP_DAYS, prune } from './shared/ledger';
import { sanitizeSettings, seedSettings, settleResetHour } from './shared/settings';
import type { Ledger, Message, Settings } from './shared/types';

const SCRIPT_ID = 'bouncer';

// Runs storage updates one at a time, so beats from several tabs never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function load(): Promise<{ settings: Settings; ledger: Ledger }> {
  const got = await browser.storage.local.get(['settings', 'ledger']);
  let settings: Settings;
  if (got.settings) {
    settings = sanitizeSettings(got.settings);
  } else {
    settings = seedSettings();
    await browser.storage.local.set({ settings });
  }
  const ledger: Ledger = got.ledger?.days && got.ledger?.live ? got.ledger : emptyLedger();
  return { settings, ledger };
}

// Registers the content script for every tracked domain.
async function syncScripts(settings: Settings): Promise<void> {
  const matches = settings.sites.flatMap((site) => originPatterns(site.domain)).sort();
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] }).catch(() => []);
  const current: string[] = [...(existing[0]?.matches ?? [])].sort();
  if (existing.length > 0 && current.join(' ') === matches.join(' ')) return;
  if (existing.length > 0) await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (matches.length === 0) return;
  await browser.scripting.registerContentScripts([
    {
      id: SCRIPT_ID,
      js: ['content.js'],
      matches,
      runAt: 'document_start',
      allFrames: false,
      persistAcrossSessions: true,
    },
  ]);
}

// Starts the content script in tabs that were open before their site was tracked.
async function injectOpenTabs(settings: Settings): Promise<void> {
  const tabs = await browser.tabs.query({}).catch(() => []);
  for (const tab of tabs) {
    if (!tab.url || tab.id === undefined) continue;
    if (!settings.sites.some((site) => urlOnSite(tab.url, site.domain))) continue;
    await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => undefined);
  }
}

async function sync(): Promise<void> {
  const { settings } = await serial(load);
  await syncScripts(settings);
  await injectOpenTabs(settings);
}

async function handle(message: Message, sender: any): Promise<unknown> {
  const now = Date.now();
  switch (message.type) {
    case 'init':
      await sync();
      return { ok: true };
    case 'beat':
      return serial(async () => {
        const { settings, ledger } = await load();
        if (!siteForHost(settings.sites, message.domain)) return { ok: false };
        applyBeat(ledger, settings, message.domain, now, message.stop);
        if (Object.keys(ledger.days).length > KEEP_DAYS) prune(ledger, settings);
        await browser.storage.local.set({ ledger });
        return { ok: true };
      });
    case 'unlock':
      return serial(async () => {
        const { settings, ledger } = await load();
        const site = settings.sites.find((s) => s.domain === message.domain);
        if (!site || !applyUnlock(ledger, settings, site, now)) return { ok: false };
        await browser.storage.local.set({ ledger });
        return { ok: true };
      });
    case 'lock':
      return serial(async () => {
        const { ledger } = await load();
        if (!applyLock(ledger, message.domain, now)) return { ok: false };
        await browser.storage.local.set({ ledger });
        return { ok: true };
      });
    case 'saveSettings': {
      const settings = await serial(async () => {
        const { ledger } = await load();
        const next = settleResetHour(sanitizeSettings(message.settings), now);
        prune(ledger, next);
        await browser.storage.local.set({ settings: next, ledger });
        return next;
      });
      await syncScripts(settings);
      await injectOpenTabs(settings);
      return { ok: true };
    }
    case 'badge':
      if (sender.tab?.id !== undefined) await browser.action.setBadgeText({ text: message.text, tabId: sender.tab.id });
      return { ok: true };
    case 'closeTab':
      if (sender.tab?.id !== undefined) await browser.tabs.remove(sender.tab.id);
      return { ok: true };
    case 'sync':
      await sync();
      return { ok: true };
  }
}

browser.runtime.onMessage.addListener((message: Message, sender: unknown, sendResponse: (reply: unknown) => void) => {
  handle(message, sender).then(sendResponse, () => sendResponse({ ok: false }));
  return true;
});

browser.runtime.onInstalled.addListener(() => void sync());
browser.runtime.onStartup.addListener(() => void sync());
browser.permissions.onAdded.addListener(() => void sync());
