import { CHALLENGE_CSS, createChallengeView, type ChallengeView } from './shared/challenge-view';
import { formatHour } from './shared/format';

const WAIT_MS = 5000;
// Each step after the wait starts over when left alone this long.
const IDLE_MS = 10_000;

const CSS = [
  ':host{--chal-todo:#565d6b;--chal-done:#7be0a4;--chal-next:#f2f4f8;--chal-wrong:#ff6b5e}',
  '*{box-sizing:border-box}',
  '.wrap{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#0d0f13;color:#e8eaf0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;overflow:auto}',
  '.card{width:100%;max-width:640px}',
  'h1{margin:0 0 28px;font-size:34px;line-height:1.15;font-weight:650;letter-spacing:-.01em}',
  '.slot{margin:0 0 24px}',
  '.slot:empty{display:none}',
  '.actions{display:flex;gap:10px}',
  'button{font:inherit;font-weight:600;padding:10px 18px;border-radius:8px;border:1px solid transparent;cursor:pointer}',
  'button:focus-visible{outline:1px solid rgba(242,244,248,.4);outline-offset:2px}',
  '.primary{background:#f2f4f8;color:#0d0f13;min-width:176px;font-variant-numeric:tabular-nums}',
  '.primary.go{background:#7be0a4}',
  '.primary:disabled{background:#252a33;color:#8a92a3;cursor:default}',
  '.ghost{background:transparent;color:#e8eaf0;border-color:#343a46}',
  '[hidden]{display:none!important}',
  '@media (max-width:560px){h1{font-size:26px}}',
  CHALLENGE_CSS,
].join('\n');

const HOST_STYLE = [
  'all:initial',
  'position:fixed',
  'inset:0',
  'width:100vw',
  'height:100vh',
  'max-width:none',
  'max-height:none',
  'margin:0',
  'padding:0',
  'border:0',
  'display:block',
  'visibility:visible',
  'opacity:1',
  'pointer-events:auto',
  'z-index:2147483647',
  'background:#0d0f13',
]
  .map((rule) => rule + ' !important')
  .join(';');

export interface GateInfo {
  domain: string;
  unlocksLeft: number;
  unlockMin: number;
  resetHour: number;
  stringLength: number;
}

type Phase = 'idle' | 'waiting' | 'ready' | 'typing' | 'confirm' | 'sent';

export class Gate {
  readonly host: HTMLElement;
  private readonly title: HTMLElement;
  private readonly slot: HTMLElement;
  private readonly unlock: HTMLButtonElement;
  private phase: Phase = 'idle';
  private waitLeft = 0;
  private waitTimer: ReturnType<typeof setInterval> | null = null;
  private challenge: ChallengeView | null = null;
  private info: GateInfo | null = null;
  private shown = '';

  constructor(
    private readonly onUnlock: () => void,
    onClose: () => void,
  ) {
    this.host = document.createElement('div');
    this.host.setAttribute('style', HOST_STYLE);
    this.host.setAttribute('popover', 'manual');
    const root = this.host.attachShadow({ mode: 'closed' });
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
      const node = document.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    const style = document.createElement('style');
    style.textContent = CSS;
    const wrap = el('div', 'wrap');
    const card = el('div', 'card');
    this.title = el('h1', '');
    this.slot = el('div', 'slot');
    const actions = el('div', 'actions');
    this.unlock = el('button', 'primary');
    this.unlock.addEventListener('click', () => this.advance());
    const close = el('button', 'ghost', 'Close tab');
    close.addEventListener('click', onClose);
    actions.append(this.unlock, close);
    card.append(this.title, this.slot, actions);
    wrap.append(card);
    root.append(style, wrap);
    this.host.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  }

  get typing(): boolean {
    return this.phase === 'typing';
  }

  // Puts the gate on top of the page. Safe to call again.
  mount(): void {
    const parent = document.documentElement;
    if (!parent) return;
    if (!this.host.isConnected) parent.append(this.host);
    try {
      if (!this.host.matches(':popover-open')) this.host.showPopover();
    } catch {
      // The fixed position and z-index still cover the page.
    }
  }

  unmount(): void {
    this.stopWait();
    this.host.remove();
  }

  update(info: GateInfo): void {
    const key = JSON.stringify(info);
    if (key === this.shown) return;
    this.shown = key;
    const before = this.info;
    this.info = info;
    if (info.unlocksLeft <= 0 || (before && before.stringLength !== info.stringLength && this.phase === 'typing')) {
      this.setPhase('idle');
    }
    this.title.textContent =
      info.domain + ' is locked' + (info.unlocksLeft <= 0 ? ' until ' + formatHour(info.resetHour) : '');
    this.paint();
  }

  press(e: KeyboardEvent): void {
    if (this.phase === 'typing') this.waitLeft = IDLE_MS;
    this.challenge?.press(e);
  }

  // Leaving the tab pauses the wait and restarts the challenge.
  onHidden(): void {
    this.challenge?.reset();
  }

  // Called when the background refused the unlock.
  unlockFailed(): void {
    if (this.phase === 'sent') this.setPhase('idle');
  }

  private advance(): void {
    if (!this.info || this.info.unlocksLeft <= 0) return;
    if (this.phase === 'idle') this.setPhase('waiting');
    else if (this.phase === 'ready') this.setPhase('typing');
    else if (this.phase === 'confirm') {
      this.setPhase('sent');
      this.onUnlock();
    }
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.stopWait();
    this.challenge = null;
    this.slot.textContent = '';
    if (phase !== 'idle' && phase !== 'sent') {
      const next: Phase = phase === 'waiting' ? 'ready' : 'idle';
      this.waitLeft = phase === 'waiting' ? WAIT_MS : IDLE_MS;
      let last = Date.now();
      this.waitTimer = setInterval(() => {
        const now = Date.now();
        if (document.visibilityState === 'visible') this.waitLeft -= Math.min(now - last, 1000);
        last = now;
        if (this.waitLeft <= 0) this.setPhase(next);
        else this.paint();
      }, 100);
    }
    if (phase === 'typing' && this.info) {
      this.challenge = createChallengeView(document, this.info.stringLength, () => this.setPhase('confirm'));
      this.slot.append(this.challenge.el);
    }
    // Each step needs its own click.
    this.unlock.blur();
    this.paint();
  }

  private stopWait(): void {
    if (this.waitTimer !== null) clearInterval(this.waitTimer);
    this.waitTimer = null;
  }

  private paint(): void {
    const info = this.info;
    if (!info) return;
    const none = info.unlocksLeft <= 0;
    this.unlock.hidden = none || this.phase === 'typing' || this.phase === 'sent';
    this.unlock.disabled = this.phase === 'waiting';
    this.unlock.classList.toggle('go', this.phase === 'confirm');
    let text = 'Unlock (' + info.unlocksLeft + ' left)';
    if (this.phase === 'waiting') text = 'Proceed in ' + Math.ceil(this.waitLeft / 1000);
    else if (this.phase === 'ready') text = 'Do challenge';
    else if (this.phase === 'confirm') text = 'Unlock for ' + info.unlockMin + ' min';
    if (this.unlock.textContent !== text) this.unlock.textContent = text;
  }
}
