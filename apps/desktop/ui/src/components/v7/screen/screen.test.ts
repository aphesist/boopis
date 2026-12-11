// @vitest-environment jsdom
/* Screen: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: what a screen
   reader meets. */
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './screen';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: Screen', () => {
  it('draws the component its contract names (data-kit="Screen")', () => {
    const el = put(kit.screen({ shows: 'live', src: 'data:,', label: 'iris\'s computer' }));
    expect(el.matches('[data-kit~="Screen"]')).toBe(true);
    expect(contract.name).toBe('Screen');
  });
  it('shows the picture live, the Orbit connecting, the glyph off; a card by default', () => {
    expect(put(kit.screen({ shows: 'live', src: 'data:,', label: 'x' })).querySelector('img')).not.toBeNull();
    expect(put(kit.screen({ shows: 'connecting', label: 'x' })).querySelector('[data-kit~="Orbit"]')).not.toBeNull();
    const off = put(kit.screen({ shows: 'off', label: 'x', note: 'Can\'t reach it' }));
    expect([off.dataset['shows'], off.dataset['fit'], off.querySelector('.k7-screen__note')!.textContent]).toEqual(['off', 'card', 'Can\'t reach it']);
  });
  it('a thumb leaves its note out: there is no room for words', () => {
    expect(put(kit.screen({ shows: 'off', fit: 'thumb', label: 'x', note: 'Off' })).querySelector('.k7-screen__note')).toBeNull();
  });
});

describe('scene: Screen', () => {
  it('is one image named by its label, the picture itself unnamed', () => {
    const el = put(kit.screen({ shows: 'live', src: 'data:,', label: 'iris\'s computer' }));
    expect([el.getAttribute('role'), el.getAttribute('aria-label'), el.querySelector('img')!.getAttribute('alt')]).toEqual(['img', 'iris\'s computer', '']);
  });
});
