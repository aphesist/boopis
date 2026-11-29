// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { morph } from './morph';

describe('keyed reconciliation (owner test 1, 15)', () => {
  it('keeps matching elements, writes what differs, inserts and removes the rest', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p data-bot="a">A <orb-avatar shape="circle" color="#111" reaction="idle"></orb-avatar></p><p data-bot="b">B</p>';
    const a = host.querySelector('[data-bot="a"]'), orb = host.querySelector('orb-avatar') as Element;
    orb.setAttribute('reaction', 'working');   /* the runtime's */
    morph(host, '<p data-bot="a" class="x">A2 <orb-avatar shape="star" color="#111" reaction="idle"></orb-avatar></p><p data-bot="c">C</p>');
    expect(host.querySelector('[data-bot="a"]')).toBe(a);
    expect(host.querySelector('orb-avatar')).toBe(orb);
    expect(orb.getAttribute('shape')).toBe('star');
    expect(orb.getAttribute('reaction')).toBe('working');
    expect(a?.className).toBe('x');
    expect(a?.firstChild?.nodeValue).toBe('A2 ');
    expect(host.querySelector('[data-bot="b"]')).toBeNull();
    expect(host.querySelector('[data-bot="c"]')?.textContent).toBe('C');
  });
});
