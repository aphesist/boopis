// @vitest-environment jsdom
/* New bot's shapes are the bot itself in each shape (the owner, 4 December 2026): the rest pose at the home angle, drawn once and still,
   never woken by the pointer; a colour pick repaints every one in place. */
import { describe, expect, it, vi } from 'vitest';
import { lookPicker } from './look-picker';
import { REST_REACTION } from '@boopis/ui';

const HOME = '38 22 -24';   /* K08 B, the rest pose's angle (orb-pose.ts) */

describe('the look picker\'s shapes', () => {
  it('each shape is a still miniature of the bot at rest, at the home angle', () => {
    const p = lookPicker({ value: { shape: 'circle', color: '#3ecfa6' }, both: true, onPick: () => {} });
    const orbs = [...p.el.querySelectorAll('[data-look-kind="shape"] orb-avatar')];
    expect(orbs.length).toBeGreaterThan(5);
    for (const o of orbs) {
      expect([o.getAttribute('reaction'), o.getAttribute('home'), o.hasAttribute('static'), o.getAttribute('color')]).toEqual([REST_REACTION, HOME, true, '#3ecfa6']);
      expect(o.parentElement?.hasAttribute('data-orb-rest')).toBe(false);   /* not a rest surface: the pointer does not wake it */
    }
  });
  it('a colour pick repaints every shape in place, and none is drawn again', () => {
    const onPick = vi.fn();
    const p = lookPicker({ value: { shape: 'circle', color: '#3ecfa6' }, both: true, onPick });
    document.body.append(p.el);
    const before = [...p.el.querySelectorAll('[data-look-kind="shape"] orb-avatar')];
    const g = p.el.querySelector<HTMLElement>('[data-look-kind="colour"]') as HTMLElement;
    const other = g.querySelector<HTMLElement>('[role="radio"]:not([aria-checked="true"])')?.dataset['value'] as string;
    g.dispatchEvent(new CustomEvent('ui:change', { detail: { value: other }, bubbles: true }));
    const after = [...p.el.querySelectorAll('[data-look-kind="shape"] orb-avatar')];
    expect(after).toEqual(before);
    const drawn = new Set(after.map((o) => o.getAttribute('color')));
    expect(drawn.size).toBe(1);
    expect(drawn.has('#3ecfa6')).toBe(false);
    expect(onPick).toHaveBeenCalledWith('color', { shape: 'circle', color: other });
  });
});
