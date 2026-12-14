// @vitest-environment jsdom
/* The first run's "where bots work" with no containers yet: the pick opens its setup, and containers that answer are the answer. */
import { describe, expect, it } from 'vitest';
import type { Place } from '../../data';
import { kindTiles, laterRow, needsSetup, otherCard, ready, setupCard } from './place';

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

describe('the three places as equals (8a to 8g)', () => {
  const text = (html: string): string => { const el = document.createElement('div'); el.innerHTML = html; return el.textContent ?? ''; };
  it('shows the three tiles with their words, and Later when none is open', () => {
    const t = text(kindTiles());
    for (const w of ['This computer', 'Containers', 'A server you rent', 'Always on', 'A computer of yours', 'Paired by a code']) expect(t).toContain(w);
    expect(text(laterRow)).toContain('Change it any time in Settings, General.');
    const el = document.createElement('div'); el.innerHTML = kindTiles('yours');
    expect(el.querySelector('[data-lab-kinds][data-compact], [data-lab-kinds]')).not.toBeNull();
  });
  it('opens a server\'s address and a computer of yours\' steps in place, each with Later', () => {
    const server = document.createElement('div'); server.innerHTML = otherCard('server', '203.0.113.24');
    expect(server.textContent).toContain('Bots there keep working when this computer is off.');
    expect(server.querySelector<HTMLInputElement>('[data-ob-host]')?.value).toBe('203.0.113.24');
    expect(server.querySelector('[data-value="check"]')?.textContent).toContain('Check');
    const yours = document.createElement('div'); yours.innerHTML = otherCard('yours');
    for (const w of ['A Mac mini, an old laptop: any computer of yours that stays on.', 'Install boopis on it', 'Check the code', 'On another network?']) expect(yours.textContent).toContain(w);
    expect(yours.querySelector('[data-value="later"]')).not.toBeNull();
  });
});
