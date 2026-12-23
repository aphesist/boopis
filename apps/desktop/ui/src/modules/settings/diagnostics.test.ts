// @vitest-environment jsdom
/* Settings › Diagnostics › Rendering (L-motion-2): reduced motion, the renderer, the scroll edges, the motion setting and the last
   interaction's frames; what is not known shows as Unknown. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../../core/settings';
import { fakeDiagnostics } from '../../lab/settings-fixtures';
import { diagnosticsPage } from './diagnostics';
import { resetSettingsHost, setSettingsHost } from './host';

let reducedNow = false;
vi.mock('../../core/dom', async (orig) => ({ ...(await orig<typeof import('../../core/dom')>()), reduced: () => reducedNow }));

const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await tick(); };
const valueOf = (el: HTMLElement, label: string): string => {
  const row = [...el.querySelectorAll<HTMLElement>('[data-part="rendering"] .k7-row')].find((r) => r.querySelector('.k7-row__label')?.firstChild?.textContent === label);
  if (!row) throw new Error('no row ' + label);
  return row.querySelector('.k7-row__value')?.textContent ?? '';
};
async function show(host = fakeDiagnostics()): Promise<HTMLElement> {
  setSettingsHost({ diagnostics: () => host });
  const { el } = diagnosticsPage();
  document.body.append(el);
  await settle();
  return el;
}

beforeEach(() => {
  localStorage.clear(); resetSettingsHost(); reducedNow = false;
  document.body.replaceChildren(); document.documentElement.removeAttribute('data-edge-look');
});

describe('Diagnostics: Rendering', () => {
  it('shows each field', async () => {
    reducedNow = true;
    document.documentElement.setAttribute('data-edge-look', 'blur');
    localStorage.setItem(KEYS.look, JSON.stringify({ motion: 'snappy' }));
    const el = await show(fakeDiagnostics({ on: true }));
    expect(el.querySelector('.k7-section [data-part="rendering"]')).not.toBeNull();
    expect(valueOf(el, 'Reduced motion')).toBe('On');
    expect(valueOf(el, 'Renderer policy')).toBe('WebKit default');
    expect(valueOf(el, 'Scroll edges')).toBe('Blur');
    expect(valueOf(el, 'Motion setting')).toBe('Snappy');
    expect(valueOf(el, 'Last interaction')).toBe('p95 12.4 ms · max 31.2 ms · 2 over 20 ms');
  });
  it('says which motion is in use and why, reduced motion first', async () => {
    const { kit } = await import('@boopis/ui');
    const said = async (paint: 'gpu' | 'cpu' | 'unknown', asked: 'full' | 'dip' | 'none' | null = null): Promise<string[]> => {
      kit.setMotionFacts({ paint, asked });
      const el = await show(), row = [...el.querySelectorAll<HTMLElement>('[data-part="rendering"] .k7-row')].find((r) => r.querySelector('.k7-row__label')?.firstChild?.textContent === 'Motion in use');
      const out = [valueOf(el, 'Motion in use'), row?.querySelector('.k7-row__sub')?.textContent ?? ''];
      el.remove();
      return out;
    };
    expect(await said('gpu')).toEqual(['Full', 'The graphics card draws this window.']);
    expect(await said('cpu')).toEqual(['Small moves only', 'The processor draws this window.']);
    expect(await said('unknown')).toEqual(['Small moves only', 'What draws this window is unknown.']);
    expect(await said('cpu', 'full')).toEqual(['Full', 'Set by BOOPIS_MOTION.']);
    expect(await said('gpu', 'dip')).toEqual(['Short fades', 'Set by BOOPIS_MOTION.']);
    expect(await said('gpu', 'none')).toEqual(['Small moves only', 'Set by BOOPIS_MOTION.']);
    reducedNow = true;
    expect(await said('gpu')).toEqual(['Short fades', 'The system asks for less motion.']);
  });
  it('says so before any interaction was measured', async () => {
    const el = await show(fakeDiagnostics({ on: true, frames: null }));
    expect(valueOf(el, 'Last interaction')).toBe('No interaction measured yet');
    expect(valueOf(el, 'Reduced motion')).toBe('Off');
  });
  it('shows Unknown for a renderer the host cannot report and for scroll edges not yet chosen', async () => {
    const el = await show({ ...fakeDiagnostics({ on: true }), renderer: async () => null });
    expect(valueOf(el, 'Renderer policy')).toBe('Unknown');
    expect(valueOf(el, 'Scroll edges')).toBe('Unknown');
  });
  it('redraws the frame line when a new interaction is measured', async () => {
    let done = (): void => undefined, frames: { p95: number; max: number; over20: number; frames: number } | null = null;
    const base = fakeDiagnostics({ on: true });
    const el = await show({ ...base, interaction: () => ({ on: () => true, set: () => undefined, last: () => frames, onDone: (fn) => { done = fn; return () => undefined; } }) });
    expect(valueOf(el, 'Last interaction')).toBe('No interaction measured yet');
    frames = { p95: 9, max: 12, over20: 0, frames: 60 };
    done(); await settle();
    expect(valueOf(el, 'Last interaction')).toBe('p95 9 ms · max 12 ms · 0 over 20 ms');
  });
  it('says Off while measuring is off, and the switch turns it on and off', async () => {
    const host = fakeDiagnostics();
    const el = await show(host);
    expect(valueOf(el, 'Last interaction')).toBe('Off');
    el.querySelector<HTMLElement>('[data-set="frames"]')?.click();
    await settle();
    expect(host.interaction().on()).toBe(true);
    expect(valueOf(el, 'Last interaction')).not.toBe('Off');
    el.querySelector<HTMLElement>('[data-set="frames"]')?.click();
    await settle();
    expect(host.interaction().on()).toBe(false);
    expect(valueOf(el, 'Last interaction')).toBe('Off');
  });
});
