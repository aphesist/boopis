// @vitest-environment jsdom
/* Orbit: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: what a screen
   reader meets. */
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './orbit';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: Orbit', () => {
  it('draws the component its contract names (data-kit="Orbit")', () => {
    const el = put(kit.orbit({ label: 'Connecting' }));
    expect(el.matches('[data-kit~="Orbit"]')).toBe(true);
    expect(contract.name).toBe('Orbit');
  });
  it('a centre dot and two satellites on a ring that moves only in motion', () => {
    const el = put(kit.orbit({}));
    expect([el.querySelectorAll('.k7-orbit__dot').length, el.querySelectorAll('.k7-orbit__sat').length]).toEqual([1, 2]);
    expect(el.querySelector('.k7-orbit__ring')!.hasAttribute('data-live')).toBe(true);
  });
});

describe('scene: Orbit', () => {
  it('is a status named by its word, or "Loading" with none', () => {
    const a = put(kit.orbit({ label: 'Connecting' }));
    expect([a.getAttribute('role'), a.getAttribute('aria-label'), a.textContent]).toEqual(['status', null, 'Connecting']);
    const b = put(kit.orbit({}));
    expect(b.getAttribute('aria-label')).toBe('Loading');
  });
});
