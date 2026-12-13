// @vitest-environment jsdom
/* The first run's "where bots work" with no containers yet: the pick opens its setup, and containers that answer are the answer. */
import { describe, expect, it } from 'vitest';
import type { Place } from '../../data';
import { needsSetup, ready, setupCard } from './place';

const BOX: Place = { id: 'container', kind: 'container', label: 'This computer', hint: '', state: 'needs_runtime', reason: null, bots: [], fingerprint: null, publicKey: null, installs: 'Docker' };

describe('This computer in the first run', () => {
  it('opens its setup while containers cannot take a bot, and is the answer once they can', () => {
    for (const s of ['needs_runtime', 'stopped', 'installing', 'install_failed', 'manual', 'restart']) { expect(needsSetup(s)).toBe(true); expect(ready({ ...BOX, state: s })).toBe(false); }
    for (const s of ['ready', 'download', 'downloading']) { expect(needsSetup(s)).toBe(false); expect(ready({ ...BOX, state: s })).toBe(true); }
    expect(needsSetup(undefined)).toBe(false);
    expect(ready(undefined)).toBe(false);
  });
  it('draws the containers row with its one action, and Later', () => {
    const el = document.createElement('div'); el.innerHTML = setupCard(BOX);
    expect(el.textContent).toContain('Bots work here, each in a container');
    expect(el.querySelector('[data-computer="install"]')?.textContent).toContain('Install Docker');
    expect(el.querySelector('[data-value="later"]')).not.toBeNull();
    el.innerHTML = setupCard({ ...BOX, state: 'installing' });
    expect(el.querySelector('[data-computer]')).toBeNull();
  });
});
