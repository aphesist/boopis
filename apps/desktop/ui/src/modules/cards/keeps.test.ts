// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { setProvider } from '../../data';
import type { FormOutcome, FormSpec, FormsSource } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { FORM_SPECS } from '../../lab/fixtures';
import { validateForm } from './form-model';
import { createCard } from './index';
import type { HxCard } from './index';
import { useFormsHost } from './forms-host';
import { cap } from './parts';

let sent: Array<{ id: string; outcome: FormOutcome }>, cancelled: string[], refuse: string | null;
const host = {
  submit: (id: string, outcome: FormOutcome) => { if (refuse) return Promise.reject(new Error(refuse)); sent.push({ id, outcome }); return Promise.resolve(); },
  cancel: (id: string) => { cancelled.push(id); return Promise.resolve(); }, signin: () => Promise.resolve(),
  pickerItems: () => [], pickFolder: () => Promise.resolve(null), can: { signin: true, upload: true, folder: false }
} as unknown as FormsSource;
const KEY = 'sk-test-0000000000000000';
let n = 0, moved: Keyframe[][] = [];
const fixture = (k: string, extra: Record<string, unknown> = {}): FormSpec => ({ ...JSON.parse(JSON.stringify(FORM_SPECS[k])), id: k + String(++n), ...extra }) as FormSpec;
const mount = (s: FormSpec): HxCard => { const c = createCard('form', s as never, { size: 'inline' }) as HxCard; document.body.append(c); return c; };
const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const secret = (c: HTMLElement): HTMLInputElement => c.querySelector<HTMLInputElement>('input[data-secret]') as HTMLInputElement;
const type = (i: HTMLInputElement, v: string): void => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
const answer = (c: HTMLElement, action: 'submit' | 'defer' | 'cancel'): HTMLElement => c.querySelector<HTMLElement>('.k7-ask__answers [data-action="' + action + '"]') as HTMLElement;
const kept = (c: HxCard): string => JSON.stringify((c.formState as { sec?: Record<string, string> } | null)?.sec ?? {});

beforeAll(() => { setProvider(createMockProvider({ simulate: false })); });
beforeEach(() => {
  sent = []; cancelled = []; refuse = null; moved = [];
  Element.prototype.animate = ((frames: Keyframe[]) => { moved.push(frames); return { cancel: () => undefined, addEventListener: () => undefined }; }) as unknown as typeof Element.prototype.animate;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); useFormsHost(host); document.body.replaceChildren();
});
afterEach(() => { useFormsHost(null); vi.restoreAllMocks(); });

const laidOut = (): (() => void) => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', { get: () => document.body, configurable: true });
  return () => { delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent; };
};

describe('a typed secret', () => {
  it('has left the fields and the memory before the card is drawn again, so no fading copy holds it', async () => {
    const flat = laidOut(), c = mount(fixture('credential')), at: string[] = [];
    type(secret(c), KEY);
    c.addEventListener('hx:card-state', () => { at.push(kept(c) + [...document.querySelectorAll('input')].map((i) => i.value).join()); });
    answer(c, 'submit').click();
    await tick();
    expect(sent.map((x) => x.outcome.secrets)).toEqual([{ key: KEY }]);
    expect(at.length).toBeGreaterThan(0);
    expect(at.join()).not.toContain(KEY);
    expect(c.querySelector('.cd-ghost input[data-secret]')).not.toBeNull();
    flat();
  });
  it('is forgotten by Later and by Cancel, and by a card drawn again with an empty field', () => {
    for (const how of ['defer', 'cancel'] as const) {
      const c = mount(fixture('credential', how === 'defer' ? { defer: true } : {}));
      type(secret(c), KEY);
      expect(kept(c)).toContain(KEY);
      answer(c, how).click();
      expect(kept(c), how).not.toContain(KEY);
    }
    const c = mount(fixture('credential'));
    type(secret(c), KEY);
    c.update({ why: 'Another reason to ask.' });
    expect(secret(c).value).toBe('');
    expect(kept(c)).not.toContain(KEY);
  });
  it('is forgotten when the time to answer runs out', () => {
    vi.useFakeTimers();
    const c = mount(fixture('credential', { expiresAt: Date.now() + 5000 }));
    type(secret(c), KEY);
    expect(kept(c)).toContain(KEY);
    vi.advanceTimersByTime(10_000);
    expect(c.state).toBe('expired');
    expect(kept(c)).not.toContain(KEY);
    expect(secret(c)?.value ?? '').not.toContain(KEY);
    vi.useRealTimers();
  });
  it('is trimmed when it is pasted', async () => {
    const c = mount(fixture('credential')), i = secret(c);
    i.value = '  ' + KEY + '\n';
    i.dispatchEvent(new Event('paste', { bubbles: true }));
    await tick(5);
    expect(i.value).toBe(KEY);
    expect(kept(c)).toContain('"' + KEY + '"');
  });
});

describe('one ask, drawn in more than one place', () => {
  const twins = (k: string): [HxCard, HxCard] => { const s = fixture(k); return [mount(s), mount(JSON.parse(JSON.stringify(s)) as FormSpec)]; };
  it('an answer given in one is every one’s; a typed secret and what is being typed stay where they are', async () => {
    const [a, b] = twins('credential');
    type(secret(a), 'x');
    answer(a, 'submit').click();
    expect([a.state, b.state]).toEqual(['invalid', 'open']);
    type(secret(a), KEY);
    expect(kept(b)).toBe('{}');
    answer(a, 'submit').click();
    expect([a.state, b.state]).toEqual(['submitting', 'submitting']);
    expect(kept(b)).toBe('{}');
    await tick();
    expect([a.state, b.state]).toEqual(['done', 'done']);
    expect(b.data['receiptText']).toBe(a.data['receiptText']);
    expect(sent).toHaveLength(1);
  });
  it('put off in one place, it still waits in the other', () => {
    const [a, b] = twins('approval');
    answer(a, 'defer').click();
    expect([a.state, b.state]).toEqual(['deferred', 'open']);
  });
  it('a send that failed opens them all again', async () => {
    refuse = 'The keychain is locked.';
    const [a, b] = twins('credential');
    type(secret(a), KEY);
    answer(a, 'submit').click();
    await tick();
    expect([a.state, b.state]).toEqual(['open', 'open']);
  });
  it('a mirror of an ask does not wait on the person a second time', () => {
    const counts: number[] = [], off = on('hx:attention', (d) => { if (d.source === 'cards') counts.push(d.count); });
    const s = fixture('credential'), c = mount(s);
    expect(c.attn()).toBe(true);
    c.setAttribute('data-mirror', '');
    expect(c.attn()).toBe(false);
    off();
  });
});

describe('the card around a form', () => {
  it('marks the control that waits for F8, says busy in a value while it sends, and drops the mark once it is answered', async () => {
    const c = mount(fixture('credential'));
    expect(c.querySelectorAll('[data-hx-attention]')).toHaveLength(1);
    expect(secret(c).hasAttribute('data-hx-attention')).toBe(true);
    type(secret(c), KEY);
    answer(c, 'submit').click();
    expect(c.getAttribute('aria-busy')).toBe('true');
    await tick();
    expect(c.hasAttribute('aria-busy')).toBe(false);
    expect(c.querySelector('[data-hx-attention]')).toBeNull();
  });
  it('a change of state fades an inert copy that takes no focus, and the card grows or shrinks to its new height', async () => {
    const flat = laidOut(), c = mount(fixture('credential'));
    let h = 300;
    c.getBoundingClientRect = () => ({ height: (h -= 100), width: 400 }) as DOMRect;
    type(secret(c), KEY);
    answer(c, 'submit').click();
    await tick();
    const ghost = c.querySelector<HTMLElement>('.cd-ghost');
    expect(ghost?.inert).toBe(true);
    expect(ghost?.getAttribute('aria-hidden')).toBe('true');
    expect(ghost?.contains(document.activeElement)).toBe(false);
    expect(moved.some((frames) => frames.some((f) => 'height' in f))).toBe(true);
    flat();
  });
});

describe('what a form lets through', () => {
  it('a permission’s “once” is given by holding, never by Enter', async () => {
    const c = mount(fixture('permission')), hold = c.querySelector<HTMLElement>('[data-hold]') as HTMLElement;
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await tick();
    expect(sent).toEqual([]);
    expect(document.activeElement).toBe(hold);
  });
  it('a theme is answered in the app: neither Keep nor Reject is told to the asker', async () => {
    answer(mount(fixture('theme')), 'submit').click();
    answer(mount(fixture('theme')), 'cancel').click();
    await tick();
    expect([sent, cancelled]).toEqual([[], []]);
  });
  it('a number is typed in a text field: the platform’s number field grows spin buttons', () => {
    const c = mount({ id: 'num', kind: 'choice', title: 'How many?', schema: { properties: { n: { type: 'integer', title: 'Count' } } } } as unknown as FormSpec);
    expect(c.querySelector<HTMLInputElement>('input[data-name="n"]')?.type).toBe('text');
  });
  it('the brand stays lowercase at the start of a sentence', () => {
    expect([cap('boopis asks'), cap('nina asks')]).toEqual(['boopis asks', 'Nina asks']);
    const long = (name: string): string => JSON.stringify(validateForm({ id: 'own', kind: 'choice', title: 'Names', schema: { properties: { [name]: { type: 'string', maxLength: 2 } } } } as unknown as FormSpec, { [name]: 'too long' }, {}));
    expect(long('boopis')).not.toContain('Boopis');
    expect(long('nina')).toContain('Nina');
  });
});
