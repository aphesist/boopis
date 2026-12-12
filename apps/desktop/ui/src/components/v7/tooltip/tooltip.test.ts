// @vitest-environment jsdom
/* Tooltip: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: its
   behaviour in jsdom, keys and clicks to events and ARIA. */
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './tooltip';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const EX: Parameters<typeof kit.html.tooltip>[0] = { label: 'Copy', keys: 'mod+C' };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: Tooltip', () => {
  it('draws the component its contract names (data-kit="Tooltip")', () => {
    const el = put(kit.tooltip(EX));
    expect(el.matches('[data-kit~="Tooltip"]') || !!el.querySelector('[data-kit~="Tooltip"]')).toBe(true);
    expect(contract.name).toBe('Tooltip');
  });
  it('is a tooltip that says the name, then the keys', () => {
    const t = put(kit.tooltip({ label: 'Copy', keys: 'mod+C' }));
    expect(t.getAttribute('role')).toBe('tooltip');
    expect(t.firstElementChild?.textContent).toBe('Copy');
    expect(t.querySelector('[data-kit~="Kbd"]')).not.toBeNull();
  });
});

describe('story: a bot\'s preview', () => {
  const PV = { markHTML: '<i class="mk"></i>', name: 'iris', text: 'The plan table only shows when signed in.' };
  it('draws its mark, its name and its last words, and says so in data-preview', () => {
    const t = put(kit.tooltip({ label: 'iris', preview: PV }));
    expect(t.hasAttribute('data-preview')).toBe(true);
    expect(t.querySelector('.k7-tip__mark .mk')).not.toBeNull();
    expect(t.querySelector('.k7-tip__name')?.textContent).toBe('iris');
    expect(t.querySelector('.k7-tip__last')?.textContent).toBe(PV.text);
  });
  it('escapes what the bot said and leaves the plain tooltip alone without a preview', () => {
    const t = put(kit.tooltip({ label: 'iris', preview: { ...PV, text: '<b>x</b>' } }));
    expect(t.querySelector('.k7-tip__last')?.innerHTML).toBe('&lt;b&gt;x&lt;/b&gt;');
    const plain = put(kit.tooltip({ label: 'iris' }));
    expect(plain.hasAttribute('data-preview')).toBe(false);
    expect(plain.querySelector('.k7-tip__last')).toBeNull();
  });
});
