// @vitest-environment jsdom
/* Tiles: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: its behaviour in
   jsdom, presses to events and ARIA. */
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './tiles';
import type { TilesOpts } from './tiles';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const G = (n = 0): TilesOpts => ({ label: 'Goals', head: 'Pick up to three.', tiles: ['a', 'b', 'c', 'd'].map((v, i) => ({ label: v.toUpperCase(), value: v, icon: 'code', chosen: i < n })), max: 3, action: { label: 'Next', on: n > 0 } });
beforeEach(() => { document.body.replaceChildren(); });

describe('story: Tiles', () => {
  it('draws the component its contract names (data-kit="Tiles")', () => {
    const el = put(kit.tiles(G()));
    expect(el.matches('[data-kit~="Tiles"]')).toBe(true);
    expect(contract.name).toBe('Tiles');
  });
  it('a goal is a toggle; the count and the action say how many are chosen', () => {
    const el = put(kit.tiles(G(1)));
    expect([...el.querySelectorAll('.k7-tiles__tile')].map((t) => t.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(el.querySelector('.k7-tiles__note')?.textContent).toBe('1 of 3');
    expect(put(kit.tiles(G(0))).querySelector('[data-tiles-act]')?.getAttribute('aria-disabled')).toBe('true');
  });
  it('bots: each a bot over a chip of its job, and the foot\'s quiet line', () => {
    const el = put(kit.tiles({ variant: 'bots', label: 'Bots', tiles: [{ label: 'Reviews pull requests', value: 'kai', leadHTML: '<i data-orb></i>' }], action: { label: 'Got it' }, note: 'Yours get their own jobs next' }));
    expect(el.querySelector('[data-kit-part="TileBot"] [data-orb]')).toBeTruthy();
    expect(el.querySelector('.k7-tiles__note')?.textContent).toBe('Yours get their own jobs next');
  });
  it('labs: a tile per lab with its mark, name and word, no frame and no foot; one that opens says so; enter staggers them (2c)', () => {
    const el = put(kit.tiles({ variant: 'labs', label: 'Plans', enter: 2, tiles: [{ label: 'Claude', value: 'a', leadHTML: '<i data-mark></i>', word: { text: 'Signed in', tone: 'ok' } }, { label: 'Gemini', value: 'g', opens: true, chosen: true }, { label: 'Z.ai', value: 'z', opens: true }] }));
    const t = [...el.querySelectorAll<HTMLElement>('[data-kit-part="LabTile"]')];
    expect(t.map((x) => x.querySelector('.k7-tiles__name')?.textContent)).toEqual(['Claude', 'Gemini', 'Z.ai']);
    expect(t[0]?.querySelector('[data-mark]')).toBeTruthy();
    expect(t[0]?.querySelector('[data-kit~="StatusWord"]')?.textContent).toContain('Signed in');
    expect(t[1]?.querySelector('.k7-tiles__noword'), 'no word: its line is kept').toBeTruthy();
    expect(t.map((x) => x.getAttribute('aria-expanded'))).toEqual([null, 'true', 'false']);
    expect(el.classList.contains('k7-block')).toBe(false);
    expect(el.querySelector('.k7-tiles__foot')).toBeNull();
    expect(el.hasAttribute('data-enter')).toBe(true);
    expect(el.getAttribute('style')).toBe('--enter-at:2');
    expect(t[2]?.getAttribute('style')).toBe('--i:2');
    expect(put(kit.tiles({ variant: 'labs', label: 'Keys', compact: true, tiles: [{ label: 'A', value: 'a' }] })).hasAttribute('data-compact')).toBe(true);
  });
});

describe('scene: Tiles', () => {
  it('a press toggles a goal and says so; past the most it is refused', () => {
    const el = put(kit.tiles(G(2)));
    const seen: string[] = [];
    el.addEventListener('ui:change', (e) => { seen.push(String((e as CustomEvent<{ value: string }>).detail.value)); });
    el.querySelector<HTMLButtonElement>('[data-value="c"]')?.click();
    expect(el.querySelector('[data-value="c"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.k7-tiles__note')?.textContent).toBe('3 of 3');
    el.querySelector<HTMLButtonElement>('[data-value="d"]')?.click();
    expect(el.querySelector('[data-value="d"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(seen).toEqual(['c']);
    el.querySelector<HTMLButtonElement>('[data-value="a"]')?.click();
    expect(el.querySelector('.k7-tiles__note')?.textContent).toBe('2 of 3');
  });
  it('a listener that cancels keeps the goal as it was', () => {
    const el = put(kit.tiles(G(0)));
    el.addEventListener('ui:change', (e) => { e.preventDefault(); });
    el.querySelector<HTMLButtonElement>('[data-value="a"]')?.click();
    expect(el.querySelector('[data-value="a"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('[data-tiles-act]')?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('scene: Tiles (labs)', () => {
  it('a lab tile only says it was pressed: ui:change with its value, and nothing toggles', () => {
    const el = put(kit.tiles({ variant: 'labs', label: 'Plans', tiles: [{ label: 'Claude', value: 'anthropic.signin' }] }));
    const seen: string[] = [];
    el.addEventListener('ui:change', (e) => { seen.push(String((e as CustomEvent<{ value: string }>).detail.value)); });
    el.querySelector<HTMLElement>('.k7-tiles__lab')?.click();
    expect(seen).toEqual(['anthropic.signin']);
    expect(el.querySelector('.k7-tiles__lab')?.hasAttribute('aria-pressed')).toBe(false);
  });
});
