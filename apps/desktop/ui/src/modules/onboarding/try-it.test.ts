/* Try it, live (feedforward section 13, boards O-P04a to O-P04d): the app's reader on the pre-typed draft, the recording when it
   cannot read, and the reading setting each answer writes. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runFirstRun } from './setup';
import { TRY_DRAFT, tryMarks, tryResult } from './try-it';
import type { FirstRead } from './try-it';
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
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); });

describe('scene: Try it, live', { timeout: 15000 }, () => {
  const MARKS: ReadResult = { rev: 1, stale: false, level: null, assumptions: [{ id: 'a1', text: 'the helpers in billing/' }], marks: [
    { id: 'm1', at: 9, text: 'the billing helpers', kind: 'scope', reading: 'Read as', question: '', options: [], guess: '', free: false },
    { id: 'm2', at: 33, text: 'ship it', kind: 'action', reading: 'I read', question: 'What does “ship it” mean here?', options: [{ value: 'pr', label: 'Open a pull request', desc: '' }, { value: 'merge', label: 'Merge it into main', desc: '' }], guess: 'pr', free: false }
  ] };
  const toTry = async (reader: () => Promise<FirstRead | null>): Promise<void> => {
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, reader });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
  };
  it('reads the draft with the app\'s reader: its marks on the draft, the question open on the first with options, no recording', async () => {
    const drafts: string[] = [];
    await toTry(() => Promise.resolve((d) => { drafts.push(d); return Promise.resolve(MARKS); }));
    expect(drafts).toEqual([TRY_DRAFT]);
    expect(title()).toBe('One thing boopis does differently');
    expect(document.querySelector('[data-fr-live]')?.getAttribute('data-fr-live')).toBe('live');
    expect([...document.querySelectorAll('[data-fr-try] [data-fr-mark]')].map((m) => [m.textContent, m.getAttribute('data-mark')])).toEqual([['the billing helpers', 'shown'], ['ship it', 'open']]);
    expect(document.querySelector('[data-fr-try]')?.textContent).toContain('Will assume: the helpers in billing/');
    expect(document.querySelector('[data-fr-recorded]'), 'a live read is not called a recording').toBeNull();
    expect([...document.querySelectorAll('[data-fr-reading] [data-kit~="MenuRow"]')].map((r) => r.getAttribute('data-value'))).toEqual(['pr', 'merge']);
    press('[data-fr-reading] [data-kit~="MenuRow"][data-value="merge"]'); await flush();
    expect(title()).toBe('Keep reading your drafts?');
    expect(document.querySelector('[data-fr-mark="m2"]')?.getAttribute('data-mark')).toBe('chosen');
    expect(document.querySelector('[data-fr-try]')?.textContent).toContain('Sent with it: Merge it into main');
    press('[data-setup="off"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(loadFeedforward().on, 'Turn it off writes the setting').toBe(false);
    expect(readsHere('sessions')).toBe(false);
  });
  it('Keep it on writes the setting on', async () => {
    saveFeedforward({ ...loadFeedforward(), on: false });
    await toTry(() => Promise.resolve(() => Promise.resolve(MARKS)));
    press('[data-fr-reading] [data-kit~="MenuRow"]'); await flush();
    press('[data-setup="keep"]'); await flush();
    expect(loadFeedforward().on).toBe(true);
  });
  it('a read that fails: the recording, said to be one because boopis could not read', async () => {
    await toTry(() => Promise.resolve(() => Promise.reject(new Error('gone'))));
    expect(title()).toBe('One thing boopis does differently');
    expect(document.querySelector('[data-fr-recorded]')?.textContent).toContain('boopis could not read just now and shows a recorded example.');
    expect(document.querySelectorAll('[data-fr-try] [data-mark]').length, 'never an empty composer').toBeGreaterThan(0);
  });
  it('no model to read with: the recording with its own notice; skipping keeps the setting as it is', async () => {
    await toTry(() => Promise.resolve(() => Promise.resolve({ ...MARKS, marks: [], skipped: 'no_reader' })));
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
  it('a read that does not answer in time is the failed recording; marks off the draft are left out', () => {
    expect(tryResult(null)).toEqual({ state: 'recorded', why: 'failed' });
    expect(tryResult({ ...MARKS, marks: [], skipped: 'timeout' })).toEqual({ state: 'recorded', why: 'failed' });
    expect(tryMarks(TRY_DRAFT, [{ ...MARKS.marks[1]!, at: 3 }, MARKS.marks[0]!]).map((m) => m.id)).toEqual(['m1']);
  });
});
