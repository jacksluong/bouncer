import { emptyLedger } from './ledger';
import { sanitizeSettings } from './settings';
import type { Ledger, Settings } from './types';

export interface State {
  // null until the background page has seeded the defaults.
  settings: Settings | null;
  ledger: Ledger;
}

function parseLedger(raw: unknown): Ledger {
  const l = raw as Partial<Ledger> | undefined;
  if (!l || typeof l.days !== 'object' || typeof l.live !== 'object' || !l.days || !l.live) return emptyLedger();
  return l as Ledger;
}

export async function readState(): Promise<State> {
  const got = await browser.storage.local.get(['settings', 'ledger']);
  return {
    settings: got.settings ? sanitizeSettings(got.settings) : null,
    ledger: parseLedger(got.ledger),
  };
}

// Calls back with the fresh state whenever settings or the ledger change.
export function watchState(state: State, onChange: () => void): void {
  browser.storage.onChanged.addListener((changes: Record<string, { newValue?: unknown }>, area?: string) => {
    // Safari can leave the area out in content scripts.
    if (area && area !== 'local') return;
    if (changes.settings) state.settings = changes.settings.newValue ? sanitizeSettings(changes.settings.newValue) : null;
    if (changes.ledger) state.ledger = parseLedger(changes.ledger.newValue);
    if (changes.settings || changes.ledger) onChange();
  });
}
