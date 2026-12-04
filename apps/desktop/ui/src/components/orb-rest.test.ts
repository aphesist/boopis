// @vitest-environment jsdom
/* An idle bot rests at the home angle wherever it is drawn (the owner, 4 December 2026: "the fixed angle should be the default state of an
   idle / non-animated bot"); a live state turns it out of the home and settling brings it back, in place. */
import { describe, expect, it } from 'vitest';
import { orbHtml, settle } from './orb';
import type { OrbOpts } from './orb';
import { HOME, REST_REACTION } from './orb-pose';

const drawn = (html: string): Element => document.createRange().createContextualFragment(html).querySelector('orb-avatar') as Element;
const look = (o: Element): string[] => ['reaction', 'idle-motion', 'home'].map((k) => o.getAttribute(k) ?? '');

describe('the rest at the home', () => {
  it('an idle bot wears the pose, its idle off, on a rest surface, a chat head, a still avatar and a status line alike', () => {
    const kai = { id: 'kai', name: 'kai', state: 'idle' };
    for (const o of [{ size: 28, rest: true }, { size: 88, live: true, motion: 'calm' }, { size: 28, still: true }, { size: 16 }] as OrbOpts[]) {
      expect(look(drawn(orbHtml(kai, o)))).toEqual([REST_REACTION, 'off', HOME]);
    }
  });
  it('a bot in a state is awake out of the home', () => {
    const o = drawn(orbHtml({ id: 'kai', name: 'kai', state: 'needs' }, { size: 88, live: true }));
    expect(o.getAttribute('reaction')).not.toBe(REST_REACTION);
    expect(o.getAttribute('idle-motion')).not.toBe('off');
  });
  it('settling: a live state wakes it, idle puts it back in the pose at the home, on the same element', () => {
    const o = drawn(orbHtml({ id: 'kai', name: 'kai', state: 'idle' }, { size: 88, live: true }));
    settle(o, 'listening');
    expect(look(o)).toEqual(['listening', 'calm', HOME]);
    settle(o, 'idle');
    expect(look(o)).toEqual([REST_REACTION, 'off', HOME]);
  });
});
