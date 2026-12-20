import { CHALLENGE_CSS, createChallengeView } from '../shared/challenge-view';
import { nextResetFor, targetResetHour } from '../shared/day';
import { normalizeDomain, originPatterns } from '../shared/domain';
import { formatDuration, formatHour } from '../shared/format';
import { siteStatus } from '../shared/ledger';
import {
  LIMIT_OPTIONS,
  looseningReasons,
  MAX_UNLOCKS_OPTIONS,
  newSite,
  sanitizeSettings,
  STRING_LENGTH_OPTIONS,
  UNLOCK_OPTIONS,
  withResetHour,
} from '../shared/settings';
import { readState, watchState, type State } from '../shared/store';
import type { Message, Settings, Site } from '../shared/types';

type View = { name: 'main' } | { name: 'site'; domain: string } | { name: 'confirm'; next: Settings; reasons: string[]; back: View };
type Child = Node | string | null | false;

const app = document.getElementById('app') as HTMLElement;
let state: State = { settings: null, ledger: { days: {}, live: {} } };
let view: View = { name: 'main' };
const access: Record<string, boolean> = {};
// Settings as last rendered.
let shownSettings = '';
// Refreshes the live numbers of the current view.
let refresh: () => void = () => {};
let onKey: ((e: KeyboardEvent) => void) | null = null;
// True once the user has clicked or pressed a key in the popup.
let touched = false;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') el.className = String(value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value as EventListener);
    else if (value === true) el.setAttribute(key, '');
    else if (value !== false && value != null) el.setAttribute(key, String(value));
  }
  for (const child of children) if (child) el.append(child);
  return el;
}

function send(message: Message): Promise<any> {
  return browser.runtime.sendMessage(message).catch(() => undefined);
}

const ICONS = {
  plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  check: 'M3 8.5l3.5 3.5L13 4.5',
};

function iconButton(name: keyof typeof ICONS, label: string, type: 'button' | 'submit' = 'button'): HTMLButtonElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return h('button', { type, class: 'icon', 'aria-label': label, title: label }, svg);
}

// Reads the stored state again.
async function pull(): Promise<void> {
  const fresh = await readState();
  state.settings = fresh.settings;
  state.ledger = fresh.ledger;
}

function plural(n: number, word: string): string {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

function statusText(site: Site, settings: Settings, now: number): string {
  const status = siteStatus(site, settings, state.ledger, now);
  if (status.state === 'open') return formatDuration(status.leftMs) + ' left';
  if (status.state === 'unlocked') return 'Unlocked, ' + formatDuration(status.leftMs) + ' left';
  if (status.unlocksLeft > 0) return 'Locked, ' + plural(status.unlocksLeft, 'unlock') + ' left';
  return 'Locked until ' + formatHour(new Date(nextResetFor(settings, now)).getHours());
}

function select(id: string, options: number[], value: number, label: (n: number) => string): HTMLSelectElement {
  const el = h('select', { id });
  for (const option of options) el.append(h('option', { value: option }, label(option)));
  el.value = String(value);
  return el;
}

function isOn(toggle: HTMLElement): boolean {
  return toggle.getAttribute('aria-checked') === 'true';
}

function setOn(toggle: HTMLElement, on: boolean): void {
  toggle.setAttribute('aria-checked', String(on));
}

function toggle(id: string, on: boolean): HTMLButtonElement {
  const el = h('button', { id, type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on) });
  el.addEventListener('click', () => setOn(el, !isOn(el)));
  return el;
}

async function checkAccess(settings: Settings): Promise<void> {
  await Promise.all(
    settings.sites.map(async (site) => {
      access[site.domain] = await browser.permissions.contains({ origins: originPatterns(site.domain) }).catch(() => false);
    }),
  );
}

function go(next: View): void {
  view = next;
  render();
}

// Saves at once when the change only tightens. Loosening goes through the challenge.
function submit(next: Settings, back: View): void {
  const prev = state.settings;
  if (!prev) return;
  const clean = sanitizeSettings(next);
  const reasons = looseningReasons(prev, clean);
  if (reasons.length > 0) return go({ name: 'confirm', next: clean, reasons, back });
  void send({ type: 'saveSettings', settings: clean })
    .then(pull)
    .then(() => go(back));
}

function renderMain(settings: Settings): void {
  const rows = h('div', { class: 'rows' });
  let painted = '';
  const paintList = (): void => {
    const now = Date.now();
    const sites = settings.sites.map((site) => ({
      site,
      blocked: access[site.domain] === false,
      unlocked: siteStatus(site, settings, state.ledger, now).state === 'unlocked',
      status: statusText(site, settings, now),
    }));
    // Rebuilt only on a change, so a click never lands on a row that is being replaced.
    const key = JSON.stringify(sites.map((row) => [row.site.domain, row.blocked, row.unlocked, row.status]));
    if (key === painted) return;
    painted = key;
    rows.textContent = '';
    for (const { site, blocked, unlocked, status } of sites) {
      const open = (): void => go({ name: 'site', domain: site.domain });
      const row = h(
        'div',
        { class: 'site' },
        h(
          'button',
          { class: 'site-main', onclick: open },
          h('span', { class: 'site-name' }, site.domain),
          h('span', { class: 'site-status' }, blocked ? 'Needs access' : status),
        ),
      );
      if (unlocked && !blocked) {
        const lock = (): void => {
          void send({ type: 'lock', domain: site.domain })
            .then(pull)
            .then(paintList);
        };
        row.append(h('button', { onclick: lock }, 'Lock'));
      }
      if (blocked) {
        row.append(
          h(
            'button',
            {
              onclick: () => {
                void browser.permissions
                  .request({ origins: originPatterns(site.domain) })
                  .then(() => send({ type: 'sync' }))
                  .then(() => checkAccess(settings))
                  .then(paintList)
                  .catch(() => undefined);
              },
            },
            'Grant',
          ),
        );
      }
      rows.append(row);
    }
  };

  const addInput = h('input', {
    type: 'text',
    class: 'site-input',
    placeholder: 'example.com',
    'aria-label': 'Site to add',
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
  });
  const cancel = iconButton('close', 'Cancel');
  const addRow = h('form', { class: 'site', hidden: true }, addInput, cancel, iconButton('check', 'Save site', 'submit'));
  const plus = iconButton('plus', 'Add site');
  const addError = h('p', { class: 'error' });
  const showAdd = (on: boolean): void => {
    addRow.hidden = !on;
    plus.hidden = on;
    addInput.value = '';
    addError.textContent = '';
    if (on) addInput.focus();
  };
  plus.addEventListener('click', () => showAdd(true));
  cancel.addEventListener('click', () => showAdd(false));
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') showAdd(false);
  });
  addInput.addEventListener('input', () => (addError.textContent = ''));
  addRow.addEventListener('submit', (e) => {
    e.preventDefault();
    const domain = normalizeDomain(addInput.value);
    if (!domain) return void (addError.textContent = 'Enter a domain such as example.com.');
    if (settings.sites.some((site) => site.domain === domain)) return void (addError.textContent = domain + ' is already listed.');
    const next = { ...settings, sites: [...settings.sites, newSite(domain)] };
    const saved = send({ type: 'saveSettings', settings: next });
    // Asked in the same click, so Safari accepts it as a user action.
    const asked = browser.permissions.request({ origins: originPatterns(domain) }).catch(() => false);
    void Promise.all([saved, asked])
      .then(() => send({ type: 'sync' }))
      .then(pull)
      .then(() => state.settings && checkAccess(state.settings))
      .then(() => go({ name: 'main' }));
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const hour = select('reset-hour', hours, targetResetHour(settings), formatHour);
  const length = select('string-length', STRING_LENGTH_OPTIONS, settings.stringLength, (n) => n + ' letters');
  const save = h('button', { class: 'primary', disabled: true }, 'Save');
  const dirty = (): void => {
    save.disabled = Number(hour.value) === targetResetHour(settings) && Number(length.value) === settings.stringLength;
  };
  hour.addEventListener('change', dirty);
  length.addEventListener('change', dirty);
  save.addEventListener('click', () => {
    let next: Settings = { ...settings, stringLength: Number(length.value) };
    if (Number(hour.value) !== targetResetHour(settings)) next = withResetHour(next, Number(hour.value), Date.now());
    submit(next, { name: 'main' });
  });
  const pending = settings.pendingResetHour;

  app.append(
    h('div', { class: 'sites' }, rows, addRow),
    h('div', { class: 'add' }, plus),
    addError,
    h(
      'div',
      { class: 'general' },
      h('div', { class: 'row' }, h('label', { for: 'reset-hour' }, 'Day resets at'), hour),
      pending
        ? h(
            'p',
            { class: 'muted' },
            'Resets at ' + formatHour(settings.resetHour) + ' one more time, then at ' + formatHour(pending.hour) + '.',
          )
        : '',
      h('div', { class: 'row' }, h('label', { for: 'string-length' }, 'Challenge length'), length),
      h('div', { class: 'actions end' }, save),
    ),
  );
  refresh = paintList;
  paintList();
  void checkAccess(settings).then(paintList);
}

function renderSite(settings: Settings, site: Site): void {
  const minutes = (n: number): string => (n === 60 ? '1 hr' : n + ' min');
  const limit = select('limit', LIMIT_OPTIONS, site.limitMin, minutes);
  const unlock = select('unlock', UNLOCK_OPTIONS, site.unlockMin, minutes);
  const unlocks = select('unlocks', MAX_UNLOCKS_OPTIONS, site.maxUnlocks, String);
  const exemption = toggle('exemption', site.exemption);
  const allowNav = toggle('allow-nav', site.allowNav);
  const navRow = h('div', { class: 'row' }, h('label', { for: 'allow-nav' }, 'Allow navigation within the site'), allowNav);
  const syncNav = (): void => {
    const on = isOn(exemption);
    if (!on) setOn(allowNav, false);
    allowNav.disabled = !on;
    navRow.classList.toggle('off', !on);
  };
  exemption.addEventListener('click', syncNav);
  syncNav();

  const save = (): void => {
    const edited: Site = {
      domain: site.domain,
      limitMin: Number(limit.value),
      unlockMin: Number(unlock.value),
      maxUnlocks: Number(unlocks.value),
      exemption: isOn(exemption),
      allowNav: isOn(allowNav),
    };
    submit({ ...settings, sites: settings.sites.map((s) => (s.domain === site.domain ? edited : s)) }, { name: 'main' });
  };
  const remove = (): void => {
    submit({ ...settings, sites: settings.sites.filter((s) => s.domain !== site.domain) }, { name: 'main' });
  };

  app.append(
    h('button', { class: 'link', onclick: () => go({ name: 'main' }) }, '‹ Sites'),
    h('h1', {}, site.domain),
    h('div', { class: 'row' }, h('label', { for: 'limit' }, 'Daily limit'), limit),
    h('div', { class: 'row' }, h('label', { for: 'unlock' }, 'Unlock length'), unlock),
    h('div', { class: 'row' }, h('label', { for: 'unlocks' }, 'Unlocks per day'), unlocks),
    h('div', { class: 'row' }, h('label', { for: 'exemption' }, 'Exempt non-home pages'), exemption),
    navRow,
    h(
      'div',
      { class: 'actions' },
      h('button', { onclick: remove }, 'Remove site'),
      h('button', { class: 'primary', onclick: save }, 'Save'),
    ),
  );
}

function renderConfirm(settings: Settings, confirm: Extract<View, { name: 'confirm' }>): void {
  const removed = settings.sites.filter((site) => !confirm.next.sites.some((s) => s.domain === site.domain));
  const challenge = createChallengeView(document, settings.stringLength, () => {
    onKey = null;
    void send({ type: 'saveSettings', settings: confirm.next }).then(pull).then(() => {
      for (const site of removed) void browser.permissions.remove({ origins: originPatterns(site.domain) }).catch(() => undefined);
      go({ name: 'main' });
    });
  });
  onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.repeat) return;
    challenge.press(e);
    if (e.key.length === 1) e.preventDefault();
  };
  const reasons = h('ul', { class: 'reasons' });
  for (const reason of confirm.reasons) reasons.append(h('li', {}, reason));
  app.append(
    h('h1', {}, 'This loosens a setting'),
    reasons,
    h('p', {}, 'Type these ' + settings.stringLength + ' letters with no mistakes to confirm.'),
    challenge.el,
    h('div', { class: 'actions' }, h('button', { onclick: () => go(confirm.back) }, 'Cancel')),
  );
}

function render(): void {
  shownSettings = JSON.stringify(state.settings);
  app.textContent = '';
  refresh = () => {};
  onKey = null;
  const settings = state.settings;
  if (!settings) return void app.append(h('p', { class: 'muted' }, 'Starting.'));
  if (view.name === 'confirm') return renderConfirm(settings, view);
  const domain = view.name === 'site' ? view.domain : null;
  const site = domain === null ? undefined : settings.sites.find((s) => s.domain === domain);
  if (site) return renderSite(settings, site);
  view = { name: 'main' };
  renderMain(settings);
}

// Forms are rebuilt only when settings change, so an edit is never interrupted by the ledger.
function apply(): void {
  if (JSON.stringify(state.settings) !== shownSettings && view.name !== 'confirm') render();
  else refresh();
}

async function start(): Promise<void> {
  document.head.append(h('style', {}, CHALLENGE_CSS));
  document.addEventListener('keydown', (e) => onKey?.(e));
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => (touched = true), true);
  // Safari focuses the first field when the popup opens.
  document.addEventListener('focusin', (e) => {
    if (!touched) (e.target as HTMLElement).blur();
  });
  await send({ type: 'init' });
  state = await readState();
  watchState(state, apply);
  // Storage change events can be missed, so the state is also read on a timer.
  setInterval(() => void pull().then(apply, () => undefined), 1000);
  render();
}

void start();
