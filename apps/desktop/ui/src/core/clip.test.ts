// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipSpots, tipsIfClipped, watchCuts } from './clip';

describe('cut text', () => {
  it('an item row takes its title and line as its tooltip while either is cut, and gives it back when neither is', () => {
    const host = document.createElement('div');
    host.innerHTML = '<button class="ui-row ui-row--item"><span class="ui-row__title">Frontend Design</span><span class="ui-row__sub">Plugin · Anthropic</span></button>';
    document.body.append(host);
    const row = host.querySelector('button') as HTMLElement, sub = host.querySelector('.ui-row__sub') as HTMLElement;
    expect(clipSpots(host)[0]?.[2]).toBe('Frontend Design. Plugin · Anthropic');
    Object.defineProperty(sub, 'scrollWidth', { configurable: true, value: 300 });
    Object.defineProperty(sub, 'clientWidth', { configurable: true, value: 100 });
    tipsIfClipped(clipSpots(host));
    expect(row.getAttribute('data-tip')).toBe('Frontend Design. Plugin · Anthropic');
    Object.defineProperty(sub, 'scrollWidth', { configurable: true, value: 100 });
    tipsIfClipped(clipSpots(host));
    expect(row.hasAttribute('data-tip')).toBe(false);
  });
  it('never takes a tooltip the row already had', () => {
    const host = document.createElement('div');
    host.innerHTML = '<button class="ui-row ui-row--item" data-tip="mine"><span class="ui-row__title">x</span></button>';
    document.body.append(host);
    const t = host.querySelector('.ui-row__title') as HTMLElement;
    Object.defineProperty(t, 'scrollWidth', { configurable: true, value: 300 });
    tipsIfClipped(clipSpots(host));
    expect(host.querySelector('button')?.getAttribute('data-tip')).toBe('mine');
  });
});

describe('measuring many spots', () => {
  it('reads every one before it writes to any, so the page is laid out once', () => {
    const log: string[] = [];
    const spot = (): readonly [HTMLElement, HTMLElement, string] => {
      const text = document.createElement('span');
      document.body.append(text);
      Object.defineProperty(text, 'scrollWidth', { get: () => { log.push('read'); return 300; } });
      const set = text.setAttribute.bind(text);
      text.setAttribute = (k, v) => { log.push('write'); set(k, v); };
      return [text, text, 'whole'];
    };
    tipsIfClipped([spot(), spot(), spot()]);
    expect(log).toContain('write');
    expect(log.lastIndexOf('read')).toBeLessThan(log.indexOf('write'));
  });
});

describe('watching a list for cut text', () => {
  const frames: (() => void)[] = [];
  let resized: () => void = () => undefined;
  let watched = 0;
  let fonts = new EventTarget();
  const list = (): { host: HTMLElement; row: HTMLElement; cut(on: boolean): void } => {
    const host = document.createElement('div');
    host.innerHTML = '<button class="ui-row ui-row--item"><span class="ui-row__title">Frontend Design</span></button>';
    const title = host.querySelector('.ui-row__title') as HTMLElement;
    return { host, row: host.querySelector('button') as HTMLElement, cut: (on) => { Object.defineProperty(title, 'scrollWidth', { configurable: true, value: on ? 300 : 0 }); } };
  };
  const setUp = (): void => {
    frames.length = 0; watched = 0; fonts = new EventTarget();
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resized = fn; } observe(): void { watched++; } disconnect(): void { watched--; } });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  };
  afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(document, 'fonts'); document.body.replaceChildren(); });

  it('checks again when a web font arrives: text measured in the fallback face can be cut, or not', () => {
    setUp();
    const { host, row, cut } = list();
    document.body.append(host);
    const stop = watchCuts(host);
    expect(row.hasAttribute('data-tip')).toBe(false);
    cut(true);
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(row.getAttribute('data-tip')).toBe('Frontend Design');
    stop();
    expect(watched).toBe(0);
  });
  it('writes no tooltip inside the size observer\'s own turn, but in the frame after it', () => {
    setUp();
    const { host, row, cut } = list();
    document.body.append(host);
    watchCuts(host);
    cut(true);
    resized(); resized();
    expect(row.hasAttribute('data-tip')).toBe(false);
    expect(frames).toHaveLength(1);
    frames[0]?.();
    expect(row.getAttribute('data-tip')).toBe('Frontend Design');
  });
  it('waits for a list that is not on the page yet, and stops by itself once it has left', () => {
    setUp();
    const { host, row, cut } = list();
    watchCuts(host);
    expect(watched).toBe(1);
    document.body.append(host);
    cut(true);
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(row.hasAttribute('data-tip')).toBe(true);
    host.remove();
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(watched).toBe(0);
  });
});
