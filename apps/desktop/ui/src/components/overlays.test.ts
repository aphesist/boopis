import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { closeLayer, layer, popover } from './layer';
import { FLOAT, placeAt } from './place';
import { tooltip } from './tooltip';

const el = (html: string): HTMLElement => { document.body.innerHTML = '<div id="hx-app">' + html + '</div>'; return document.querySelector('[data-anchor]') as HTMLElement; };
const box = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
const tip = (): HTMLElement | null => document.querySelector('[data-kit~="Tooltip"]');
const shown = (): boolean => tip()?.classList.contains('is-in') ?? false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
});
afterEach(() => { closeLayer(false); tooltip.hide(); vi.runAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); delete document.documentElement.dataset['modality']; document.body.replaceChildren(); });

describe('placing a surface', () => {
  it('is measured from the window\'s corner: where it stood last never narrows it', () => {
    const a = el('<button data-anchor>a</button>'), node = document.createElement('div');
    a.getBoundingClientRect = () => box(500, 100, 40, 28);
    node.style.left = '980px'; node.style.top = '0px';
    Object.defineProperty(node, 'offsetWidth', { get: () => Math.min(300, innerWidth - parseFloat(node.style.left)) });
    Object.defineProperty(node, 'offsetHeight', { value: 40 });
    placeAt(node, a, { side: 'bottom', align: 'start' });
    expect(node.style.left).toBe('500px');
    node.style.left = '980px';
    a.getBoundingClientRect = () => box(900, 100, 40, 28);
    placeAt(node, a, { side: 'bottom', align: 'start' });
    expect(parseFloat(node.style.left) + 300 + FLOAT.margin).toBe(innerWidth);
  });
  it('taller than the room on either side, it takes the roomier side and is given that room to scroll in', () => {
    const a = el('<button data-anchor>a</button>'), node = document.createElement('div');
    a.getBoundingClientRect = () => box(100, 200, 40, 28);
    Object.defineProperty(node, 'offsetWidth', { value: 200 });
    Object.defineProperty(node, 'offsetHeight', { get: () => Math.min(2000, parseFloat(node.style.getPropertyValue('--float-room')) || 2000) });
    const p = placeAt(node, a, { side: 'top' });
    expect(p.side).toBe('bottom');
    expect(node.style.getPropertyValue('--float-room')).toBe(innerHeight - FLOAT.margin - (228 + FLOAT.gap) + 'px');
  });
});

describe('a layer over a dialog', () => {
  it('a menu opened from inside a modal dialog, or a layer host, lives inside it: the top layer covers the rest', () => {
    for (const host of ['<dialog open><button data-anchor>a</button></dialog>', '<section data-layer-host><button data-anchor>a</button></section>']) {
      const a = el(host), node = document.createElement('div');
      layer.open(a, node);
      expect(node.parentElement?.matches('dialog, [data-layer-host]')).toBe(true);
      closeLayer(false);
    }
  });
  it('and so does a tooltip', () => {
    const a = el('<dialog open><button data-anchor data-tip="Close">a</button></dialog>');
    tooltip.show(a); vi.advanceTimersByTime(50);
    expect(tip()?.closest('dialog')).not.toBeNull();
  });
});

describe('one floating layer at a time', () => {
  it('opening one closes the one before, and says so on its anchor', () => {
    const a = el('<button data-anchor>a</button><button id="b">b</button>'), b = document.getElementById('b') as HTMLElement, closed = vi.fn();
    layer.open(a, document.createElement('div'), { onClose: closed });
    layer.open(b, document.createElement('div'));
    expect(closed).toHaveBeenCalledTimes(1);
    expect([a, b].map((x) => x.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
  });
  it('a press outside closes it; a press in it or on its anchor does not', () => {
    const a = el('<button data-anchor>a</button><p id="out">x</p>'), node = document.createElement('div'), closed = vi.fn();
    layer.open(a, node, { onClose: closed });
    const press = (t: Element): void => { t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); };
    press(node); press(a); expect(closed).not.toHaveBeenCalled();
    press(document.getElementById('out') as Element); expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe('what the pointer only passes over opens nothing', () => {
  const over = (t: Element): void => { t.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); };
  it('a tooltip waits for a pointer that rests', () => {
    const a = el('<button data-anchor data-tip="Name">a</button>'); tooltip.enable();
    vi.advanceTimersByTime(5000);
    over(a); vi.advanceTimersByTime(150); expect(shown()).toBe(false);
    vi.advanceTimersByTime(2000); expect(shown()).toBe(true);
  });
  it('and so does an info label\'s explanation', () => {
    const card = kit.card({ rows: [{ label: 'Smart', explain: 'Picks a model for each turn' }] });
    document.body.append(card);
    const label = card.querySelector('[data-explain]') as HTMLElement, open = (): boolean => label.getAttribute('aria-expanded') === 'true';
    label.dispatchEvent(new PointerEvent('pointerenter')); vi.advanceTimersByTime(100); expect(open()).toBe(false);
    label.dispatchEvent(new PointerEvent('pointerleave')); vi.advanceTimersByTime(3000); expect(open()).toBe(false);
    label.dispatchEvent(new PointerEvent('pointerenter')); vi.advanceTimersByTime(3000); expect(open()).toBe(true);
  });
});

describe('the focus and a floating surface', () => {
  it('a card shown on hover leaves the focus where it was', () => {
    const a = el('<input id="typing"><button data-anchor>a</button>'), typing = document.getElementById('typing') as HTMLElement;
    typing.focus();
    const content = document.createElement('button');
    popover.open(a, content, { focus: false });
    expect(document.activeElement).toBe(typing);
  });
  it('a script\'s focus after a click opens no tooltip; the keyboard\'s does', () => {
    const a = el('<button data-anchor data-tip="Name">a</button>'); tooltip.enable();
    document.documentElement.dataset['modality'] = 'pointer';
    a.focus(); vi.advanceTimersByTime(5000);
    expect(shown()).toBe(false);
    a.blur(); delete document.documentElement.dataset['modality'];
    a.focus(); vi.advanceTimersByTime(50);
    expect(shown()).toBe(true);
  });
  it('Esc closes the tooltip though a menu takes the key for itself', () => {
    const a = el('<button data-anchor data-tip="Name">a</button>'); tooltip.enable();
    a.addEventListener('keydown', (e) => { e.stopPropagation(); });
    a.focus(); vi.advanceTimersByTime(50);
    a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(shown()).toBe(false);
  });
  it('a tooltip is placed once more before it shows, when its words have their real width', () => {
    const a = el('<button data-anchor data-tip="Name">a</button>');
    a.getBoundingClientRect = () => box(innerWidth - 60, 100, 40, 28);
    let w = 40;
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => w });
    try {
      tooltip.show(a); vi.advanceTimersToNextTimer();
      w = 120; vi.advanceTimersByTime(20);
      expect(parseFloat(tip()?.style.left ?? '')).toBe(innerWidth - 120 - FLOAT.margin);
    } finally { if (real) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', real); }
  });
});
