import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('../core/dom', async (real) => ({ ...(await real<object>()), reduced: () => motion.reduced }));
const { glance, orb, orbIsStill, paintLook } = await import('./orb');
const { wireMark } = await import('./v7/mark/behaviour');
const { wireSetupPage } = await import('./v7/setup-page/behaviour');
const { setupPage } = await import('./v7/setup-page/setup-page');

const KAI = { id: 'kai', name: 'kai', state: 'working' };
const inner = (e: HTMLElement): Element => e.querySelector('orb-avatar') as Element;
beforeEach(() => { vi.useFakeTimers(); motion.reduced = false; document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('an orb, live or still', () => {
  it('is still where it is small and live where it is large, unless it is told', () => {
    expect([12, 40].map((s) => orbIsStill({}, s))).toEqual([true, false]);
    expect([orbIsStill({ live: true }, 12), orbIsStill({ still: true }, 40)]).toEqual([false, true]);
  });
  it('reduced motion reduces it and never freezes it: still no `static`, only less jelly', () => {
    const jelly = (): number => { const o = inner(orb(KAI, { size: 28 })); expect(o.hasAttribute('static')).toBe(false); expect(o.hasAttribute('data-glance')).toBe(true); return Number(o.getAttribute('jelly')); };
    const full = jelly();
    motion.reduced = true;
    expect(jelly()).toBeLessThan(full); expect(jelly()).toBeGreaterThan(0);
  });
  it('under reduced motion a few of the orbs in view glance at a time, never all', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 28, left: 0, top: 0, right: 28, bottom: 28 } as DOMRect);
    for (let i = 0; i < 8; i++) document.body.append(orb({ ...KAI, id: 'b' + i }, { size: 28 }));
    motion.reduced = true;
    glance.tick();
    const looking = document.querySelectorAll('orb-avatar[gaze]').length;
    expect(looking).toBeGreaterThan(0); expect(looking).toBeLessThan(8);
    motion.reduced = false; vi.runOnlyPendingTimers();
  });
  it('its eyes are cut to the surface it sits on, also when its look is painted again', () => {
    const o = inner(orb(KAI, { size: 28, surface: '--bg-3' }));
    expect(o.getAttribute('eye-color')).toContain('--bg-3');
    paintLook(o, { shape: 'circle', color: '#3b82f6' });
    expect(o.getAttribute('eye-color')).toContain('--bg-3');
  });
  it('the boopis bot keeps the theme\'s ink when its look is painted again', () => {
    const o = inner(orb({ id: 'boopis', name: 'boopis' }, { size: 28 })), ink = o.getAttribute('color');
    paintLook(o, { shape: 'circle', color: '#3b82f6' });
    expect(o.getAttribute('color')).toBe(ink);
  });
});

describe('an entrance under reduced motion', () => {
  it('a new mark is whole at once', () => {
    const m = document.createElement('span'); m.setAttribute('data-mark-new', '');
    wireMark(m); expect(m.hasAttribute('data-mark-new')).toBe(true);
    motion.reduced = true;
    wireMark(m); expect(m.hasAttribute('data-mark-new')).toBe(false);
  });
  const hello = (): HTMLElement => { document.body.innerHTML = setupPage({ title: 'x', mark: 'hero', enter: 'hello' }); const p = document.body.firstElementChild as HTMLElement; wireSetupPage(p); return p.querySelector('boopis-logo') as HTMLElement; };
  it('the hello mark opens its eyes at once; else as it arrives, or by themselves where its animation never runs', () => {
    motion.reduced = true;
    expect(hello().hasAttribute('state')).toBe(false);
    motion.reduced = false;
    const logo = hello();
    expect(logo.getAttribute('state')).toBe('sleeping');
    vi.runOnlyPendingTimers();
    expect(logo.hasAttribute('state')).toBe(false);
    const arriving = hello();
    arriving.closest('[data-kit-part~="SetupMark"]')?.dispatchEvent(new Event('animationend'));
    expect(arriving.hasAttribute('state')).toBe(false);
  });
});
