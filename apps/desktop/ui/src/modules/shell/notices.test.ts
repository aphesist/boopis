// @vitest-environment jsdom
/* Where the floating Notice sits: above the open view's composer, on the new session's view too (it covered the hint line there). */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { placeNotice } from './notices';

const rect = (el: Element, top: number, height: number): void => {
  (el as HTMLElement).getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
};
beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } }); });

describe('placeNotice', () => {
  it('the new session view’s composer is the stack the Notice stands above', () => {
    document.body.innerHTML = '<div id="hx-app"><div id="hx-notify"></div><section id="hx-view-session" class="hx-view is-active"><div class="ss-new__composer"><div class="k7-composer"></div></div></section></div>';
    const host = document.getElementById('hx-notify') as HTMLElement;
    rect(host, 0, 900);
    rect(document.querySelector('.ss-new__composer') as Element, 800, 80);
    rect(document.querySelector('.k7-composer') as Element, 800, 80);
    placeNotice(host);
    expect(host.style.getPropertyValue('--hx-notify-bottom')).toBe('100px');   /* 900 - 800 */
  });
  it('with no composer showing, nothing is written (the dock’s space)', () => {
    document.body.innerHTML = '<div id="hx-app"><div id="hx-notify"></div></div>';
    const host = document.getElementById('hx-notify') as HTMLElement;
    rect(host, 0, 900);
    placeNotice(host);
    expect(host.style.getPropertyValue('--hx-notify-bottom')).toBe('');
  });
});
