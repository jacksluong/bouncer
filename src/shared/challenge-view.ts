import { Challenge, typedChar, type KeyInfo } from './challenge';

export const CHALLENGE_CSS = [
  '.chal{font:500 20px/1.9 ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:.06em;transition:opacity .3s ease;user-select:none;-webkit-user-select:none}',
  '.chal.out{opacity:0}',
  '.ch{color:var(--chal-todo);border-bottom:2px solid transparent;padding:0 1px}',
  '.grp{display:inline-block}',
  '.ch.done{color:var(--chal-done)}',
  '.ch.next{color:var(--chal-next);border-bottom-color:var(--chal-next)}',
  '.ch.wrong{color:var(--chal-wrong);border-bottom-color:var(--chal-wrong)}',
].join('\n');

// Time after a wrong key during which keys are ignored.
const PAUSE_MS = 1000;
const FADE_OUT_AT_MS = 150;
const SWAP_AT_MS = 500;
const GROUP = 5;

export interface ChallengeView {
  el: HTMLElement;
  press(e: KeyInfo): void;
  // New string, unless a wrong-key pause is already running.
  reset(): void;
}

export function createChallengeView(doc: Document, length: number, onDone: () => void): ChallengeView {
  const el = doc.createElement('div');
  el.className = 'chal';
  const challenge = new Challenge(length);
  let spans: HTMLElement[] = [];
  let paused = false;
  let finished = false;

  function paint(): void {
    spans.forEach((span, i) => {
      span.className = 'ch' + (i < challenge.pos ? ' done' : i === challenge.pos ? ' next' : '');
    });
  }

  function render(): void {
    el.textContent = '';
    let group: HTMLElement | null = null;
    spans = [...challenge.target].map((char, i) => {
      // Lines wrap between groups of five.
      if (i % GROUP === 0) {
        if (group) el.appendChild(doc.createTextNode(' '));
        group = doc.createElement('span');
        group.className = 'grp';
        el.appendChild(group);
      }
      const span = doc.createElement('span');
      span.textContent = char;
      (group as HTMLElement).appendChild(span);
      return span;
    });
    paint();
  }

  function fail(): void {
    paused = true;
    spans[challenge.pos]?.classList.replace('next', 'wrong');
    setTimeout(() => el.classList.add('out'), FADE_OUT_AT_MS);
    setTimeout(() => {
      challenge.reset();
      render();
      el.classList.remove('out');
    }, SWAP_AT_MS);
    setTimeout(() => {
      paused = false;
    }, PAUSE_MS);
  }

  render();
  return {
    el,
    press(e) {
      if (paused || finished) return;
      const char = typedChar(e);
      if (char === null) return;
      const result = challenge.press(char);
      if (result === 'fail') return fail();
      paint();
      if (result === 'done') {
        finished = true;
        onDone();
      }
    },
    reset() {
      if (paused || finished) return;
      challenge.reset();
      render();
    },
  };
}
