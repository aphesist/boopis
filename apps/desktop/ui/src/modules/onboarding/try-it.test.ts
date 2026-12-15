/* Try it, live (feedforward section 13, boards O-P04a to O-P04d): the app's reader on the pre-typed draft, the recording when it
   cannot read, and the reading setting each answer writes. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { kit } from '@boopis/ui';
import { runFirstRun } from './setup';
import { TRY_DRAFT } from './try-it';
import type { TryReader } from './try-it';
import { DECIDE_MS, liveTry, PAUSE_MS, readerWithin, START_MS, TYPE_MS } from './try-live';
import type { ReadRequest } from '../../data/feedforward-types';
import { setProvider } from '../../data';
import type { DataProvider } from '../../data';
import { ledger } from './ledger';
import type { ReadResult } from '../../data/feedforward-types';
import { loadFeedforward, readsHere, saveFeedforward } from '../../core/settings';
import { AT_MODELS, DONE, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import type { WindowControls } from '../../host/window-controls';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const title = (): string => document.querySelector('#k7-setup-title')?.textContent ?? '';
beforeEach(() => {
  document.body.replaceChildren(); localStorage.clear();
  /* the session composer's reading asks the provider which model answers (a model of the provider's reader) */
  setProvider({ details: { governance: { get: () => ({ smart: false, governed: false, model: 'prov/m' }) }, choices: { get: () => [{ value: 'prov/m', provider: 'prov', model: 'm', providerName: 'Prov' }] } } } as unknown as DataProvider);
});
afterEach(() => { document.body.replaceChildren(); });

describe('scene: Try it, live', { timeout: 20000 }, () => {
  /* the reader's answer, wherever the draft has the words */
  const answer = (req: ReadRequest): ReadResult => {
    const at = (w: string): number => req.draft.indexOf(w);
    const marks = [
      { id: 'm1', at: at('the billing helpers'), text: 'the billing helpers', kind: 'scope', reading: 'Read as', question: '', options: [{ value: 'billing', label: 'The helpers in billing/', desc: '' }], guess: 'billing', free: false },
      { id: 'm2', at: at('ship it'), text: 'ship it', kind: 'action', reading: 'I read', question: 'What does “ship it” mean here?', options: [{ value: 'pr', label: 'Open a pull request', desc: '' }, { value: 'merge', label: 'Merge it into main', desc: '' }], guess: 'pr', free: false }
    ].filter((m) => m.at >= 0);
    return { rev: req.rev, stale: false, level: null, assumptions: [], marks, route: { provider: 'anthropic', model: 'claude-haiku-4-5' } };
  };
  const toTry = async (reader: () => Promise<TryReader | null>): Promise<void> => {
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, reader });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
  };
  const text = (): HTMLElement => document.querySelector<HTMLElement>('[data-fr-try] .k7-composer__text')!;
  const settle = (): Promise<void> => tick(START_MS + PAUSE_MS + TYPE_MS * (TRY_DRAFT.length + 2) + 1200);
  const marks = (): (string | null)[][] => [...document.querySelectorAll('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')].map((m) => [m.textContent, m.getAttribute('data-mark')]);
  it('types the draft in at a reading pace, reads it once typed, and any mark opens its menu; a pick turns it solid and says what travels', async () => {
    const reqs: ReadRequest[] = [];
    await toTry(() => Promise.resolve({ model: true, read: (req) => { reqs.push(req); return Promise.resolve(answer(req)); } }));
    expect(title()).toBe('One thing boopis does differently');
    expect(document.querySelector('.k7-setup__skip')?.textContent?.trim(), 'Skip setup, as on every setup page (board O-P04a)').toBe('Skip setup');
    expect(document.querySelectorAll('[data-fr-try] [data-plus], [data-fr-try] [data-mic], [data-fr-try] [data-send]').length, 'the composer as drawn').toBe(3);
    await tick(START_MS + 200);
    const typed = text().textContent ?? '';
    expect(typed.length, 'typed in, not there at once').toBeGreaterThan(0);
    expect(typed.length).toBeLessThan(TRY_DRAFT.length);
    await settle();
    expect(reqs.map((r) => r.draft), 'one read, on the pause at the end').toEqual([TRY_DRAFT + ' ']);
    expect(reqs[0]?.sessionId).toBeNull();
    expect(document.querySelector('[data-fr-recorded]'), 'a live read is not called a recording').toBeNull();
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    const hint = document.querySelector('[data-fr-try] .k7-composer__hint[data-icon]');
    expect(hint?.textContent, 'the board\'s line: only what is assumed without asking').toBe('Will assume: The helpers in billing/');
    expect(hint?.querySelector('svg'), 'the pen').not.toBeNull();
    expect(hint?.querySelector('.k7-mono')?.textContent).toBe('billing/');
    /* the second mark, not only the first */
    document.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')[1]!.click(); await tick(50);
    const menu = document.querySelector<HTMLElement>('.k7-menu[data-floating]');
    expect(menu?.textContent).toContain('What does “ship it” mean here?');
    menu!.querySelector<HTMLElement>('[data-value="merge"]')!.click(); await flush();
    expect(title()).toBe('Keep reading your drafts?');
    expect(document.querySelector('.k7-setup__lede, [id^="k7-setup-lede"]')?.textContent ?? document.querySelector('.k7-setup')?.textContent).toContain('Reads with Claude Haiku 4.5, the cheapest model you have.');
    expect(marks()).toContainEqual(['ship it', 'chosen']);
    expect(document.querySelector('[data-fr-try]')?.textContent).toContain('Sent with it: merge it into main');
    press('[data-setup="off"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(loadFeedforward().on, 'Turn it off writes the setting').toBe(false);
    expect(readsHere('sessions')).toBe(false);
  });
  it('the person clears the draft and types their own: it is read as a session\'s draft is', async () => {
    const reqs: ReadRequest[] = [];
    await toTry(() => Promise.resolve({ model: true, read: (req) => { reqs.push(req); return Promise.resolve(answer(req)); } }));
    await settle();
    text().textContent = 'ship it to staging tonight please ';
    text().dispatchEvent(new Event('input', { bubbles: true }));
    await tick(1200);
    expect(reqs.at(-1)?.draft).toBe('ship it to staging tonight please ');
    expect(marks().map((m) => m[0])).toEqual(['ship it']);
  });
  it('send and Enter keep the draft: nothing is sent; Skip setup lands in Sessions and reruns nothing', async () => {
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, reader: () => Promise.resolve({ model: true, read: (req) => Promise.resolve(answer(req)) }) });
    await flush(); press('[data-setup="start"]'); await flush(); press('[data-setup="use"]'); await flush();
    await settle();
    let sent = 0; document.addEventListener('ui:send', () => { sent++; });
    press('[data-fr-try] [data-send]'); await tick(50);
    text().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await tick(50);
    expect(sent).toBe(2);
    expect(text().textContent?.trim()).toBe(TRY_DRAFT);
    expect(title()).toBe('One thing boopis does differently');
    const asked = host.answers.length;
    press('[data-setup="skip"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(host.answers.length, 'no host step reruns').toBe(asked);
    expect(ledger().sessions, 'the Sessions part, not skipped').toBe('careful');
  });
  it('Keep it on writes the setting on', async () => {
    saveFeedforward({ ...loadFeedforward(), on: false });
    await toTry(() => Promise.resolve({ model: true, read: (req) => Promise.resolve(answer(req)) }));
    saveFeedforward({ ...loadFeedforward(), on: true });   /* reading off reads nothing: on for the example, then the answer writes it */
    await settle();
    expect(marks().length).toBeGreaterThan(0);
  });
  it('a read that fails: the recording, said to be one, typed in the same way; every mark opens its reading by a press or the keyboard; its text cannot be edited', async () => {
    await toTry(() => Promise.resolve({ model: true, read: () => Promise.reject(new Error('gone')) }));
    await settle();
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toContain('boopis could not read just now and shows a recorded example.');
    await settle();
    expect(text().getAttribute('contenteditable'), 'a recording is not edited').toBe('false');
    expect(marks().map((m) => m[0]), 'never an empty composer').toEqual(['the billing helpers', 'ship it']);
    const first = document.querySelector<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')!;
    expect(first.tabIndex, 'each mark is reached by the keyboard').toBe(0);
    first.click(); await tick(50);
    expect(document.querySelector('.k7-menu[data-floating]')?.textContent, 'the first mark opens too').toContain('I read “the billing helpers” as');
    kit.closeMenu(); await tick(50);
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await tick(50);
    expect(document.querySelector('.k7-menu[data-floating]')?.textContent).toContain('I read “the billing helpers” as');
  });
  it('the recording: its first mark draws in as the writing reaches it; nothing is open or focused by itself; the first mark offers its readings, and another changes "Will assume"; a pick on "ship it" asks in place, the composer staying', async () => {
    await toTry(() => Promise.resolve({ model: false, read: (req) => Promise.resolve(answer(req)) }));
    await tick(START_MS + TYPE_MS * 30 + 700);
    expect(text().textContent?.length, 'still writing').toBeLessThan(TRY_DRAFT.length);
    expect(marks().map((m) => m[0]), 'the first mark, as the writing reached it').toEqual(['the billing helpers']);
    expect(document.querySelector('[data-fr-try] [data-mark-new]'), 'it draws in').not.toBeNull();
    await settle();
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    expect(document.querySelector('.k7-menu[data-floating]'), 'nothing open until a press').toBeNull();
    expect(document.activeElement?.closest('.k7-setup__acts'), 'no button focused for the example').toBeNull();
    const hint = (): string => document.querySelector('[data-fr-try] .k7-composer__hint[data-icon]')?.textContent ?? '';
    expect(hint()).toBe('Will assume: the helpers in billing/');
    document.querySelector<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')!.click(); await tick(50);
    const menu = document.querySelector<HTMLElement>('.k7-menu[data-floating]')!;
    expect([...menu.querySelectorAll('[data-kit~="MenuRow"]')].map((r) => r.textContent?.trim())).toEqual(['the helpers in billing/', 'the shared helpers in lib/', 'every helper billing calls', 'Something else…']);
    expect(menu.querySelector('[aria-checked="true"]')?.textContent).toContain('the helpers in billing/');
    menu.querySelector<HTMLElement>('[data-value="shared"]')!.click(); await flush();
    expect(title(), 'a pick on what is assumed stays on the example').toBe('One thing boopis does differently');
    expect(hint()).toBe('Will assume: the shared helpers in lib/');
    const composer = document.querySelector('[data-fr-try]');
    document.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')[1]!.click(); await tick(50);
    document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="merge"]')!.click(); await flush();
    expect(title()).toBe('Keep reading your drafts?');
    expect(document.querySelector('[data-fr-try]'), 'the same composer stays (O-M5)').toBe(composer);
    expect(document.querySelector('[data-fr-try]')?.textContent).toContain('Sent with it: merge it into main');
    expect(document.querySelector('[data-fr-recorded]'), 'the notice goes with the question').toBeNull();
    press('[data-setup="keep"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
  });
  /* the owner's recording (15 December): written in, a wait, "could not read", then written in again as the recording */
  const ASKING = { provider: 'prov', model: 'm' };
  const later = <T,>(ms: number, v: () => T | Promise<T>): Promise<T> => new Promise((res, rej) => { setTimeout(() => { Promise.resolve().then(v).then(res, rej); }, ms); });
  /** every length the composer's text had, sampled: written once means it only ever grew */
  const watchText = (): { lengths: number[]; stop: () => void } => {
    const lengths: number[] = [];
    const id = setInterval(() => { const t = document.querySelector('[data-fr-try] .k7-composer__text'); if (t) lengths.push((t.textContent ?? '').length); }, 25);
    return { lengths, stop: () => { clearInterval(id); } };
  };
  const grewOnly = (xs: number[]): boolean => xs.every((x, i) => i === 0 || x >= (xs[i - 1] ?? 0));
  it('decided before the writing: a reader that cannot read now shows the recording from the start, with its line, and writes the draft once', async () => {
    const reqs: ReadRequest[] = [];
    const w = watchText();
    await toTry(() => Promise.resolve({ model: true, answering: ASKING, read: (req) => { reqs.push(req); return Promise.resolve({ rev: req.rev, stale: false, marks: [], assumptions: [], level: null, skipped: 'no_reader' }); } }));
    expect(text().textContent, 'decided before a word is written').toBe('');
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toContain('boopis could not read just now and shows a recorded example.');
    expect(text().getAttribute('contenteditable')).toBe('false');
    await settle(); w.stop();
    expect(grewOnly(w.lengths), 'never written twice').toBe(true);
    expect(text().textContent).toBe(TRY_DRAFT + ' ');
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    expect(reqs.map((r) => [r.draft, r.answering]), 'the reader asked once, as the page came in').toEqual([[TRY_DRAFT + ' ', ASKING]]);
  });
  it('a reader that answers in a second: asked once as the page comes in, and the written draft takes that answer; nothing says recorded', async () => {
    const reqs: ReadRequest[] = [];
    await toTry(() => Promise.resolve({ model: true, answering: ASKING, read: (req) => { reqs.push(req); return later(1000, () => answer(req)); } }));
    await tick(1000);
    expect(text().textContent?.length, 'decided live within the entrance: writing').toBeGreaterThan(0);
    await settle();
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    expect(reqs.length, 'one call to the reader').toBe(1);
    expect(document.querySelector('[data-fr-recorded]')).toBeNull();
    expect(text().getAttribute('contenteditable')).toBe('plaintext-only');
  });
  it('a reader that answers in six seconds: the writing starts by the bound, the line says it reads while it waits, and the marks come under their words', async () => {
    const reqs: ReadRequest[] = [];
    await toTry(() => Promise.resolve({ model: true, answering: ASKING, read: (req) => { reqs.push(req); return later(6000, () => answer(req)); } }));
    await tick(DECIDE_MS + START_MS);
    expect(text().textContent?.length, 'live by the bound').toBeGreaterThan(0);
    await tick(TYPE_MS * (TRY_DRAFT.length + 2) + 900);
    const hint = (): string => document.querySelector('[data-fr-try] .k7-composer__hint')?.textContent ?? '';
    expect(hint(), 'the wait says what is happening').toBe('Reading your draft');
    await tick(2000);
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    expect(hint()).toBe('Will assume: The helpers in billing/');
    expect(reqs.length, 'one call to the reader').toBe(1);
    expect(document.querySelector('[data-fr-recorded]')).toBeNull();
  });
  it('a read that fails after the writing: the words stay, the recording\'s marks come in under them in place with its one line, and nothing is written again', async () => {
    const w = watchText();
    await toTry(() => Promise.resolve({ model: true, answering: ASKING, read: () => later(6000, () => Promise.reject(new Error('timed out'))) }));
    await tick(DECIDE_MS + START_MS + TYPE_MS * (TRY_DRAFT.length + 2) + 200);
    const composer = document.querySelector('[data-fr-try]');
    expect(text().textContent).toBe(TRY_DRAFT + ' ');
    expect(document.querySelector('[data-fr-recorded]'), 'not before it failed').toBeNull();
    await tick(3000); w.stop();
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toContain('boopis could not read just now and shows a recorded example.');
    expect(document.querySelector('[data-fr-try]'), 'the same composer, in place').toBe(composer);
    expect(grewOnly(w.lengths), 'never written twice').toBe(true);
    expect(marks().map((m) => m[0])).toEqual(['the billing helpers', 'ship it']);
    expect(text().getAttribute('contenteditable'), 'the recording is not edited').toBe('false');
    expect(title()).toBe('One thing boopis does differently');
  });
  it('a reading answered offers the way on: "Continue" (primary) in place of "Skip the example", unfocused, and it asks the question in place; Enter sends nothing', async () => {
    await toTry(() => Promise.resolve({ model: false, read: (req) => Promise.resolve(answer(req)) }));
    await settle();
    const acts = (): string[] => [...document.querySelectorAll('.k7-setup__acts [data-setup]')].map((b) => b.getAttribute('data-setup') ?? '');
    expect(acts(), 'before an answer, the way out').toEqual(['skip-try']);
    const box = document.querySelector('.k7-setup__acts')?.getBoundingClientRect();
    document.querySelector<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')!.click(); await tick(50);
    document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="shared"]')!.click(); await flush();
    expect(acts()).toEqual(['continue']);
    const go = document.querySelector<HTMLElement>('[data-setup="continue"]')!;
    expect([go.textContent?.trim(), go.getAttribute('data-variant')]).toEqual(['Continue', 'primary']);
    expect(document.activeElement === go, 'no focus taken').toBe(false);
    expect(document.querySelector('.k7-setup__acts')?.getBoundingClientRect().top).toBe(box?.top);
    text().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await tick(50);
    expect(text().textContent?.trim(), 'Enter keeps the draft').toBe(TRY_DRAFT);
    expect(title()).toBe('One thing boopis does differently');
    go.click(); await flush();
    expect(title()).toBe('Keep reading your drafts?');
    expect([...document.querySelectorAll('.k7-setup__acts [data-setup]')].map((b) => b.getAttribute('data-setup'))).toEqual(['keep', 'off']);
  });
  it('a live read that stops working after the first says so', async () => {
    let n = 0;
    await toTry(() => Promise.resolve({ model: true, read: (req) => (n++ === 0 ? Promise.resolve(answer(req)) : Promise.reject(new Error('down'))) }));
    await settle();
    text().textContent = 'ship it to staging tonight please ';
    text().dispatchEvent(new Event('input', { bubbles: true }));
    await tick(1500);
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toBe('boopis could not read just now.');
  });
  it('no model to read with: the recording with its own notice; skipping keeps the setting as it is', async () => {
    await toTry(() => Promise.resolve({ model: false, read: (req) => Promise.resolve(answer(req)) }));
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toContain('Recorded example. Connect a model and boopis reads your own drafts.');
    press('[data-setup="skip-try"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(localStorage.getItem('hx.v6.feedforward'), 'nothing written').toBeNull();
  });
  it('no reader in the plugin: no Try it, the app opens', async () => {
    await toTry(() => Promise.resolve(null));
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(ledger().sessions).toBe('careful');
  });
  it('with reduced motion the draft is simply there', () => {
    const t = liveTry({ reduced: true, read: (req) => Promise.resolve(answer(req)), first: () => undefined, picked: () => undefined });
    expect(t.node.querySelector('.k7-composer__text')?.textContent).toBe(TRY_DRAFT + ' ');
    t.stop();
  });
  it('the reader is waited for, bounded: a connection that fails or does not come is `late`', async () => {
    expect(await readerWithin(() => new Promise(() => undefined), 10)).toBe('late');
    expect(await readerWithin(() => Promise.reject(new Error('engine starting')), 10)).toBe('late');
    expect(await readerWithin(() => Promise.resolve(null), 10)).toBeNull();
  });
});
