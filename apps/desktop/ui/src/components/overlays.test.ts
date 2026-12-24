import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeLayer, layer, popover } from './layer';
import { placeAt } from './place';
import { tooltip } from './tooltip';

const el = (html: string): HTMLElement => { document.body.innerHTML = '<div id="hx-app">' + html + '</div>'; return document.querySelector('[data-anchor]') as HTMLElement; };
const box = (left: number, top: number, width: number, height: number): DOMRect => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
const tip = (): HTMLElement | null => document.querySelector('.k7-tip');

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
    expect(parseFloat(node.style.left) + 300 + 8).toBe(innerWidth);
  });
  it('taller than the room on either side, it takes the roomier side and is given that room to scroll in', () => {
    const a = el('<button data-anchor>a</button>'), node = document.createElement('div');
    a.getBoundingClientRect = () => box(100, 200, 40, 28);
    Object.defineProperty(node, 'offsetWidth', { value: 200 });
    Object.defineProperty(node, 'offsetHeight', { get: () => Math.min(2000, parseFloat(node.style.getPropertyValue('--float-room')) || 2000) });
    const p = placeAt(node, a, { side: 'top' });
    expect(p.side).toBe('bottom');
    expect(node.style.getPropertyValue('--float-room')).toBe(innerHeight - 8 - (228 + 8) + 'px');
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
    a.focus(); vi.advanceTimersByTime(700);
    expect(tip()?.classList.contains('is-in') ?? false).toBe(false);
    a.blur(); delete document.documentElement.dataset['modality'];
    a.focus(); vi.advanceTimersByTime(50);
    expect(tip()?.classList.contains('is-in')).toBe(true);
  });
  it('Esc closes the tooltip though a menu takes the key for itself', () => {
    const a = el('<button data-anchor data-tip="Name">a</button>'); tooltip.enable();
    a.addEventListener('keydown', (e) => { e.stopPropagation(); });
    a.focus(); vi.advanceTimersByTime(50);
    a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tip()?.classList.contains('is-in')).toBe(false);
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
      expect(parseFloat(tip()?.style.left ?? '')).toBe(innerWidth - 120 - 8);
    } finally { if (real) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', real); }
  });
});
