// @vitest-environment jsdom
/* Settings › Appearance › Motion (L-motion-11, owner Q-3): Smooth by default; a choice is kept and swaps the root attribute the tokens read. */
import { beforeEach, describe, expect, it } from 'vitest';
import { loadLook } from '../../core/settings';
import { appearancePage } from './appearance';

beforeEach(() => { localStorage.clear(); document.body.replaceChildren(); document.documentElement.removeAttribute('data-motion'); });

describe('Appearance: Motion', () => {
  it('offers Smooth, Snappy and Bouncy, Smooth chosen; choosing one keeps it and sets html[data-motion]', () => {
    const { el } = appearancePage();
    document.body.append(el);
    const seg = el.querySelector<HTMLElement>('[data-set="motion"]');
    expect([...(seg?.querySelectorAll<HTMLElement>('[data-value]') ?? [])].map((b) => [b.dataset['value'], b.getAttribute('aria-checked')])).toEqual([['smooth', 'true'], ['snappy', 'false'], ['bouncy', 'false']]);
    seg?.querySelector<HTMLElement>('[data-value="bouncy"]')?.click();
    expect([loadLook().motion, document.documentElement.dataset['motion']]).toEqual(['bouncy', 'bouncy']);
  });
});
