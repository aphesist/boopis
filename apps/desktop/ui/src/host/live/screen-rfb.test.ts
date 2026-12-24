// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => [] as { viewOnly?: boolean; focusOnClick?: boolean; focused: number; focus(): void; disconnect(): void }[]);
vi.mock('../../vendor/novnc/core/rfb.js', () => ({ default: class { viewOnly?: boolean; focusOnClick?: boolean; focused = 0; constructor() { made.push(this); } focus(): void { this.focused++; } disconnect(): void { throw new Error('gone'); } } }));
import { novnc } from './screen-rfb';

describe('a bot\'s screen in the page', () => {
  it('takes no key and no pointer until the person has the screen, and none again once it is given back', () => {
    const view = novnc(document.createElement('div'), {} as never), rfb = made.at(-1);
    expect([rfb?.viewOnly, rfb?.focusOnClick]).toEqual([true, false]);
    view.hands?.(true);
    expect([rfb?.viewOnly, rfb?.focused]).toEqual([false, 1]);
    view.hands?.(false);
    expect([rfb?.viewOnly, rfb?.focusOnClick]).toEqual([true, false]);
    expect(() => { view.close(); }, 'a link that is gone already').not.toThrow();
  });
});
