import { Gate } from './gate';
import { nextResetFor } from './shared/day';
import { siteForHost, urlOnSite } from './shared/domain';
import { isExempt, onDocumentLoad, onInPageChange, type NavType, type TabState } from './shared/exemption';
import { badgeMinutes } from './shared/format';
import { pageIdentity } from './shared/identity';
import { siteStatus } from './shared/ledger';
import { readState, watchState, type State } from './shared/store';
import type { Message, Site } from './shared/types';

const TAB_KEY = '__bouncer_tab';
const TICK_MS = 500;
const BEAT_MS = 900;
const WARN_MS = 60_000;
const MEDIA_SCAN_MS = 1000;
const COVER_MAX_MS = 3000;
const SYNC_MS = 1000;

const TOAST_GAP = 12;
const TOAST_STYLE = [
  'all:initial',
  'position:fixed',
  'top:12px',
  'right:16px',
  'z-index:2147483647',
  'pointer-events:none',
]
  .map((rule) => rule + ' !important')
  .join(';');
const TOAST_CSS = [
  '*{box-sizing:border-box}',
  '.box{display:flex;align-items:center;justify-content:center;width:40px;height:40px;border:2px solid #fff;border-radius:20px;background:#ff5a4d;color:#000;font:700 16px/1 -apple-system,BlinkMacSystemFont,sans-serif;font-variant-numeric:tabular-nums;box-shadow:0 4px 14px rgba(0,0,0,.45)}',
  '.box.pill{width:auto;padding:0 4px 0 2px;font-size:15px}',
  '.pill .time{width:46px;text-align:center}',
  'button{height:28px;margin:0;padding:0 12px;border:0;border-radius:14px;background:#000;color:#fff;font:600 13px/1 -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer;pointer-events:auto}',
  'button:hover{background:#2b2b2b}',
  'button:focus-visible{outline:2px solid #fff;outline-offset:1px}',
  '[hidden]{display:none!important}',
].join('\n');

// Bottom edge of a bar across the top of the window, such as a navbar. 0 when there is none.
function topBarBottom(): number {
  let bottom = 0;
  for (let el = document.elementFromPoint(innerWidth - 36, 4); el && el !== document.body; el = el.parentElement) {
    if (el === document.documentElement) break;
    const rect = el.getBoundingClientRect();
    if (rect.top <= 4 && rect.height <= 160 && rect.width >= innerWidth / 2) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

// Runs the callback once the page has a root element.
function whenRoot(run: () => void): void {
  if (document.documentElement) return run();
  const observer = new MutationObserver(() => {
    if (!document.documentElement) return;
    observer.disconnect();
    run();
  });
  observer.observe(document, { childList: true });
}

// Hides the page until the first decision, so a locked feed never flashes.
function addCover(): () => void {
  const style = document.createElement('style');
  style.textContent = 'html{visibility:hidden!important}';
  let removed = false;
  whenRoot(() => {
    if (!removed) document.documentElement.append(style);
  });
  const remove = () => {
    removed = true;
    style.remove();
  };
  setTimeout(remove, COVER_MAX_MS);
  return remove;
}

function readTab(): TabState | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? 'null');
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    return { entries: parsed.entries.filter((e: unknown) => typeof e === 'string') };
  } catch {
    return null;
  }
}

function writeTab(tab: TabState): void {
  try {
    sessionStorage.setItem(TAB_KEY, JSON.stringify(tab));
  } catch {
    // The state then lasts until the next page load.
  }
}

function loadNavType(): NavType {
  const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  let type: string | undefined = entry?.type;
  try {
    type ??= (window as any).navigation?.activation?.navigationType;
  } catch {
    // Not available in this context.
  }
  if (type === 'reload') return 'reload';
  if (type === 'back_forward' || type === 'traverse') return 'back_forward';
  return 'navigate';
}

// Media elements in the page, including open shadow roots.
function findMedia(root: Node, out: HTMLMediaElement[] = []): HTMLMediaElement[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node as Element;
    if (el.localName === 'video' || el.localName === 'audio') out.push(el as HTMLMediaElement);
    if (el.shadowRoot) findMedia(el.shadowRoot, out);
  }
  return out;
}

// Identity of the page that linked here.
function referrerIdentity(): string | null {
  try {
    return pageIdentity(new URL(document.referrer));
  } catch {
    return null;
  }
}

function isAudible(media: HTMLMediaElement): boolean {
  return !media.paused && !media.ended && media.readyState > 2 && !media.muted && media.volume > 0;
}

async function main(): Promise<void> {
  const uncover = addCover();
  let state: State;
  try {
    state = await readState();
  } catch {
    uncover();
    return;
  }

  let site: Site | null = state.settings ? siteForHost(state.settings.sites, location.hostname) : null;
  let identity = pageIdentity(location);
  let lastHref = location.href;
  let lastHistoryLength = history.length;
  let tab: TabState = readTab() ?? { entries: [] };
  if (site) {
    const fromSameSite = document.referrer !== '' && urlOnSite(document.referrer, site.domain);
    tab = onDocumentLoad(readTab(), site, {
      identity,
      path: location.pathname,
      navType: loadNavType(),
      fromSameSite,
      fromIdentity: fromSameSite ? referrerIdentity() : null,
    });
    writeTab(tab);
  }

  let gate: Gate | null = null;
  let madeInert = false;
  let toast: { host: HTMLElement; box: HTMLElement; time: HTMLElement; lock: HTMLButtonElement } | null = null;
  let counting = false;
  let countDomain = '';
  let lastBeatAt = 0;
  let lastBadge: string | null = null;
  let mediaAt = 0;
  let mediaPlaying = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let syncAt = 0;
  let syncing = false;
  // Counts storage change events, so an older read never replaces newer state.
  let changes = 0;

  function send(message: Message): Promise<any> {
    try {
      return browser.runtime.sendMessage(message).catch(() => undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  }

  // False once Safari has unloaded or replaced the extension.
  function alive(): boolean {
    try {
      return Boolean(browser.runtime.id);
    } catch {
      return false;
    }
  }

  function audibleMediaPlaying(now: number): boolean {
    if (now - mediaAt >= MEDIA_SCAN_MS) {
      mediaAt = now;
      mediaPlaying = findMedia(document).some(isAudible);
    }
    return mediaPlaying;
  }

  function silencePage(): void {
    for (const media of findMedia(document)) {
      if (!media.paused) media.pause();
      const video = media as any;
      if (video.webkitPresentationMode && video.webkitPresentationMode !== 'inline') {
        try {
          video.webkitSetPresentationMode('inline');
        } catch {
          // Ignore.
        }
      }
    }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (document.body && !document.body.inert) {
      document.body.inert = true;
      madeInert = true;
    }
  }

  function setCounting(on: boolean, now: number): void {
    if (counting && (!on || countDomain !== site?.domain)) {
      void send({ type: 'beat', domain: countDomain, stop: true });
      counting = false;
    }
    if (on && site && (!counting || now - lastBeatAt >= BEAT_MS)) {
      void send({ type: 'beat', domain: site.domain, stop: false });
      lastBeatAt = now;
      counting = true;
      countDomain = site.domain;
    }
  }

  function setBadge(text: string): void {
    if (text === lastBadge) return;
    lastBadge = text;
    void send({ type: 'badge', text });
  }

  function showGate(info: Parameters<Gate['update']>[0]): void {
    if (!gate) {
      gate = new Gate(
        () => {
          const current = gate;
          void send({ type: 'unlock', domain: info.domain }).then((reply) => {
            if (!reply?.ok) current?.unlockFailed();
            refreshState();
          });
        },
        () => void send({ type: 'closeTab' }),
      );
    }
    gate.update(info);
    gate.mount();
    silencePage();
  }

  function hideGate(): void {
    if (!gate) return;
    gate.unmount();
    gate = null;
    if (madeInert && document.body) document.body.inert = false;
    madeInert = false;
  }

  // The countdown. With lockable it is a pill that also holds the Lock button.
  function showToast(text: string, lockable: boolean): void {
    if (!toast) {
      const host = document.createElement('div');
      host.setAttribute('style', TOAST_STYLE);
      const style = document.createElement('style');
      style.textContent = TOAST_CSS;
      const box = document.createElement('div');
      const time = document.createElement('span');
      time.className = 'time';
      const lock = document.createElement('button');
      lock.textContent = 'Lock';
      lock.addEventListener('click', () => {
        if (site) void send({ type: 'lock', domain: site.domain }).then(refreshState);
      });
      box.append(time, lock);
      host.attachShadow({ mode: 'closed' }).append(style, box);
      toast = { host, box, time, lock };
    }
    const { host, box, time, lock } = toast;
    if (!host.isConnected) document.documentElement?.append(host);
    if (time.textContent !== text) time.textContent = text;
    const shape = lockable ? 'box pill' : 'box';
    if (box.className !== shape) box.className = shape;
    if (lock.hidden === lockable) lock.hidden = !lockable;
    const top = Math.round(topBarBottom()) + TOAST_GAP + 'px';
    if (host.style.top !== top) host.style.setProperty('top', top, 'important');
  }

  function hideToast(): void {
    toast?.host.remove();
  }

  function checkUrl(navigationType?: string | null): void {
    const length = history.length;
    if (location.href === lastHref) {
      lastHistoryLength = length;
      return;
    }
    const replaced = navigationType ? navigationType === 'replace' : length === lastHistoryLength;
    lastHref = location.href;
    lastHistoryLength = length;
    const next = pageIdentity(location);
    if (next === identity) return;
    if (site) {
      tab = onInPageChange(tab, site, {
        oldIdentity: identity,
        newIdentity: next,
        newPath: location.pathname,
        replaced,
        msSinceLoad: performance.now(),
      });
      writeTab(tab);
    }
    identity = next;
  }

  function evaluate(): void {
    const now = Date.now();
    const settings = state.settings;
    site = settings ? siteForHost(settings.sites, location.hostname) : null;
    if (!settings || !site) {
      hideGate();
      hideToast();
      setCounting(false, now);
      setBadge('');
      return;
    }
    const exempt = isExempt(site, tab, identity, location.pathname);
    const status = siteStatus(site, settings, state.ledger, now);
    const visible = document.visibilityState === 'visible';
    if (!exempt && status.state === 'locked') {
      hideToast();
      setCounting(false, now);
      showGate({
        domain: site.domain,
        unlocksLeft: status.unlocksLeft,
        unlockMin: site.unlockMin,
        resetHour: new Date(nextResetFor(settings, now)).getHours(),
        stringLength: settings.stringLength,
      });
    } else {
      hideGate();
      const active = visible || audibleMediaPlaying(now);
      setCounting(active && !exempt, now);
      // An unlock shows its countdown on every page. A daily limit shows it near the end.
      const counting = status.state === 'unlocked' || (!exempt && status.leftMs <= WARN_MS);
      if (visible && counting) {
        showToast(String(Math.ceil(status.leftMs / 1000)), status.state === 'unlocked');
      } else {
        hideToast();
      }
    }
    setBadge(status.state === 'locked' ? '0' : badgeMinutes(status.leftMs));
  }

  // Storage change events do not always reach the page, so the state is also read on a timer.
  function refreshState(): void {
    if (syncing) return;
    syncing = true;
    syncAt = Date.now();
    const seen = changes;
    readState()
      .then((fresh) => {
        if (seen !== changes) return;
        state.settings = fresh.settings;
        state.ledger = fresh.ledger;
        evaluate();
      })
      .catch(() => undefined)
      .finally(() => {
        syncing = false;
      });
  }

  function stop(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
    hideGate();
    hideToast();
  }

  function tick(): void {
    if (!alive()) return stop();
    checkUrl();
    evaluate();
    if (Date.now() - syncAt >= SYNC_MS) refreshState();
  }

  // Keys never reach the page while the gate is up.
  function onKey(e: KeyboardEvent): void {
    if (!gate) return;
    e.stopImmediatePropagation();
    if (e.metaKey || e.ctrlKey) return;
    if (gate.typing) {
      if (e.type === 'keydown' && !e.repeat) gate.press(e);
      e.preventDefault();
      return;
    }
    const onGate = e.target === gate.host;
    if (onGate && (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
  }

  watchState(state, () => {
    changes++;
    evaluate();
  });
  for (const type of ['keydown', 'keypress', 'keyup'] as const) window.addEventListener(type, onKey, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') gate?.onHidden();
    else refreshState();
    evaluate();
  });
  window.addEventListener('pagehide', () => setCounting(false, Date.now()));
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) refreshState();
  });
  try {
    (window as any).navigation?.addEventListener('currententrychange', (e: any) => {
      checkUrl(e?.navigationType);
      evaluate();
    });
  } catch {
    // The polling in tick covers this.
  }
  timer = setInterval(tick, TICK_MS);
  whenRoot(() => {
    evaluate();
    uncover();
  });
}

const scope = globalThis as any;
if (!scope.__bouncerLoaded && window.top === window) {
  scope.__bouncerLoaded = true;
  void main();
}
