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
  it('is live above 16 px and still at 16 and under, unless it is told', () => {
    expect([16, 17].map((s) => orbIsStill({}, s))).toEqual([true, false]);
    expect([orbIsStill({ live: true }, 16), orbIsStill({ still: true }, 40)]).toEqual([false, true]);
  });
  it('reduced motion reduces it and never freezes it: still no `static`, only less jelly', () => {
    const jelly = (): (string | null)[] => { const o = inner(orb(KAI, { size: 28 })); return [o.getAttribute('jelly'), o.getAttribute('static'), o.getAttribute('data-glance')]; };
    expect(jelly()).toEqual(['.25', null, '']);
    motion.reduced = true;
    expect(jelly()).toEqual(['.12', null, '']);
  });
  it('under reduced motion at most three orbs in view glance at a time', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 28, left: 0, top: 0, right: 28, bottom: 28 } as DOMRect);
    for (let i = 0; i < 8; i++) document.body.append(orb({ ...KAI, id: 'b' + i }, { size: 28 }));
    motion.reduced = true;
    glance.tick();
    expect(document.querySelectorAll('orb-avatar[gaze]')).toHaveLength(3);
    motion.reduced = false; vi.runOnlyPendingTimers();
  });
  it('its eyes are cut to the surface it sits on, also when its look is painted again', () => {
    const o = inner(orb(KAI, { size: 28, surface: '--bg-3' }));
    expect([o.getAttribute('eye-color'), inner(orb(KAI)).getAttribute('eye-color')]).toEqual(['var(--bg-3)', 'var(--bg-2)']);
    paintLook(o, { shape: 'circle', color: '#3b82f6' });
    expect(o.getAttribute('eye-color')).toBe('var(--bg-3)');
  });
  it('the boopis bot keeps the theme\'s ink when its look is painted again', () => {
    const o = inner(orb({ id: 'boopis', name: 'boopis' }, { size: 28 }));
    paintLook(o, { shape: 'circle', color: '#3b82f6' });
    expect(o.getAttribute('color')).toBe('var(--text-strong)');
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
  it('the hello mark opens its eyes at once; else as it arrives, or within a second where its animation never runs', () => {
    motion.reduced = true;
    expect(hello().hasAttribute('state')).toBe(false);
    motion.reduced = false;
    const logo = hello();
    expect(logo.getAttribute('state')).toBe('sleeping');
    vi.advanceTimersByTime(1000);
    expect(logo.hasAttribute('state')).toBe(false);
    const arriving = hello();
    arriving.closest('[data-kit-part~="SetupMark"]')?.dispatchEvent(new Event('animationend'));
    expect(arriving.hasAttribute('state')).toBe(false);
  });
});
