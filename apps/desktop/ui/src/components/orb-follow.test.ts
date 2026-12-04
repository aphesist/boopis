// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../core/dom', async (real) => ({ ...(await real<typeof import('../core/dom')>()), reduced: () => true }));
const { restReact } = await import('./orb');
const { WORK } = await import('./orb-states');

describe('reduced motion', () => {
  it('keeps the faces and leaves the pulse and the spin out', () => {
    const w = document.createElement('span'); w.className = 'ui-orb';
    const o = document.createElement('orb-avatar'), calls: string[] = [];
    Object.assign(o, { emote: () => { calls.push('emote'); }, spin: () => { calls.push('spin'); } });
    o.setAttribute('reaction', 'pose'); o.setAttribute('size', '28');
    w.append(o); document.body.append(w);
    restReact(o, 'thinking'); restReact(o, WORK);
    expect(calls).toEqual([]);
    expect(w.hasAttribute('data-dots')).toBe(false);
    expect(o.getAttribute('reaction')).toBe(WORK);
  });
});
