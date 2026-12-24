// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { emit } from '../../core/bus';
import { state } from '../../core/state';
import { kit } from '@boopis/ui';
import { mountNotices, notifyWhenReady, placeNotice } from './notices';

const rect = (el: Element, top: number, height: number): void => {
  (el as HTMLElement).getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
};
beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe(): void { } unobserve(): void { } disconnect(): void { } }); });

describe('placeNotice', () => {
  it('the new session view’s composer is the stack the Notice stands above', () => {
    document.body.innerHTML = '<div id="hx-app"><div id="hx-notify"></div><section id="hx-view-session" class="hx-view is-active"><div class="ss-new__composer"><div class="k7-composer"></div></div></section></div>';
    const host = document.getElementById('hx-notify') as HTMLElement;
    rect(host, 0, 900);
    rect(document.querySelector('.ss-new__composer') as Element, 800, 80);
    rect(document.querySelector('.k7-composer') as Element, 800, 80);
    placeNotice(host);
    expect(host.style.getPropertyValue('--hx-notify-bottom')).toBe('100px');
  });
  it('with no composer showing, nothing is written (the dock’s space)', () => {
    document.body.innerHTML = '<div id="hx-app"><div id="hx-notify"></div></div>';
    const host = document.getElementById('hx-notify') as HTMLElement;
    rect(host, 0, 900);
    placeNotice(host);
    expect(host.style.getPropertyValue('--hx-notify-bottom')).toBe('');
  });
});

describe('a Notice that shows', () => {
  const page = '<div id="hx-app"><div id="hx-notify"><div class="k7-notify" data-in></div></div><section id="hx-view-session" class="hx-view is-active"><div class="ss-scroll"></div><div class="ss-composer"><div class="ss-strip"></div><div class="k7-composer"></div></div></section></div>';
  const host = (): HTMLElement => document.getElementById('hx-notify') as HTMLElement;
  const scroller = (top: number): HTMLElement => {
    const sc = document.querySelector<HTMLElement>('.ss-scroll') as HTMLElement;
    Object.defineProperties(sc, { scrollHeight: { value: 1000 }, clientHeight: { value: 400 } });
    sc.scrollTop = top;
    return sc;
  };
  const lay = (): void => {
    document.body.innerHTML = page;
    rect(host(), 0, 900);
    rect(document.querySelector('.k7-notify') as Element, 700, 44);
    rect(document.querySelector('.ss-composer') as Element, 800, 80);
    rect(document.querySelector('.ss-strip') as Element, 760, 32);
    rect(document.querySelector('.k7-composer') as Element, 800, 80);
  };
  it('stands over the strip that stands over the composer, never on it', () => {
    lay();
    placeNotice(host());
    expect(host().style.getPropertyValue('--hx-notify-bottom')).toBe('140px');
  });
  it('the thread makes room for it: a reader at the end is kept there, one who read up is left alone, and the room goes with it', () => {
    lay();
    const room = (): string => (document.getElementById('hx-app') as HTMLElement).style.getPropertyValue('--hx-notify-room');
    const sc = scroller(590);
    placeNotice(host());
    expect(room()).toBe('44px');
    expect(sc.scrollTop).toBe(1000);
    sc.scrollTop = 590; sc.setAttribute('data-read-up', '');
    placeNotice(host());
    expect(sc.scrollTop).toBe(590);
    sc.removeAttribute('data-read-up'); sc.scrollTop = 200;
    placeNotice(host());
    expect(sc.scrollTop).toBe(200);
    document.querySelector('.k7-notify')?.removeAttribute('data-in');
    placeNotice(host());
    expect(room()).toBe('');
  });
  it('moves with the stack’s top when the stack grows', async () => {
    const seen: Array<{ run: () => void; on: Element[] }> = [];
    vi.stubGlobal('ResizeObserver', class { on: Element[] = []; constructor(run: () => void) { seen.push({ run, on: this.on }); } observe(e: Element): void { this.on.push(e); } unobserve(): void { return; } disconnect(): void { this.on.length = 0; } });
    lay();
    mountNotices();
    placeNotice(host());
    const watching = seen.find((o) => o.on.includes(document.querySelector('.ss-composer') as Element));
    expect(watching?.on).toContain(document.querySelector('.ss-strip'));
    rect(document.querySelector('.ss-strip') as Element, 700, 92);
    watching?.run();
    await new Promise((r) => { setTimeout(r, 40); });
    expect(host().style.getPropertyValue('--hx-notify-bottom')).toBe('200px');
  });
  it('one handed over while the app loads waits for the shell; where there is no app it shows at once', () => {
    const said = vi.spyOn(kit, 'notify').mockImplementation(() => undefined as never);
    document.body.innerHTML = '<div id="hx-app" class="is-booting"></div>';
    notifyWhenReady('The bots were repaired.');
    expect(said).not.toHaveBeenCalled();
    emit('hx:ready', { state });
    expect(said.mock.calls.map((c) => c[0])).toEqual(['The bots were repaired.']);
    emit('hx:ready', { state });
    document.body.innerHTML = '';
    notifyWhenReady('No app yet.');
    expect(said.mock.calls.map((c) => c[0])).toEqual(['The bots were repaired.', 'No app yet.']);
    said.mockRestore();
  });
});
