const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export function randomLetters(length: number): string {
  const bytes = new Uint8Array(length * 2);
  let out = '';
  while (out.length < length) {
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      // 234 is the largest multiple of 26 below 256, so every letter is equally likely.
      if (b < 234 && out.length < length) out += LETTERS[b % 26];
    }
  }
  return out;
}

export interface KeyInfo {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}

// The character a key press types, or null for modifiers, shortcuts, and navigation keys.
export function typedChar(e: KeyInfo): string | null {
  if (e.metaKey || e.ctrlKey || e.key.length !== 1) return null;
  return e.key.toLowerCase();
}

export type PressResult = 'advance' | 'done' | 'fail';

export class Challenge {
  target: string;
  pos = 0;

  constructor(
    readonly length: number,
    private readonly generate: (length: number) => string = randomLetters,
  ) {
    this.target = generate(length);
  }

  press(char: string): PressResult {
    if (char !== this.target[this.pos]) return 'fail';
    this.pos += 1;
    return this.pos >= this.target.length ? 'done' : 'advance';
  }

  // New string, progress cleared.
  reset(): void {
    this.target = this.generate(this.length);
    this.pos = 0;
  }
}
