/* The first run's setup (modules/onboarding/setup.ts; boards O-P01 to O-P04): every step of the whole-window pages, drawn by the module
   itself against a scripted setup host and a providers host with the boards' content (lab/onboarding-fixtures.ts). The lab has no host,
   so the window's three glyphs show. */
import { runFirstRun } from '../../../modules/onboarding/setup';
import type { FirstRunOptions } from '../../../modules/onboarding/setup';
import type { LaterFeature } from '../../../data/types';
import type { ReadResult } from '../../../data/feedforward-types';
import type { ProviderState, ProvidersBridge } from '../../../host/providers-bridge';
import type { SetupStatus } from '../../../host/setup-bridge';
import { AT_MODELS, BLOCKED, DONE, FOUND, NO_ENGINE, NOT_SIGNED_IN, OLLAMA, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../onboarding-fixtures';
import { emit } from '../../../core/bus';
import { markSetup, saveAnswers } from '../../../modules/onboarding/ledger';
import { KEYS, writeJSON } from '../../../core/settings';
import { frames } from '../../story';
import type { Render, State, Story } from '../../types';

interface Run { before?: () => void; script: SetupStatus[]; hang?: boolean; list?: ProviderState[]; probe?: ProviderState[]; host?: Partial<ProvidersBridge>; opts?: Partial<FirstRunOptions>; start?: boolean; then?: (root: HTMLElement) => Promise<void> | void; layout?: 'close' | 'mac'; /** a menu stands open (it holds the focus): no blur */ open?: boolean }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const press = async (root: HTMLElement, sel: string, ms = 500): Promise<void> => { root.querySelector<HTMLElement>(sel)?.click(); await wait(ms); };
export const drawSetup = (r: Run): Render => async ({ root }) => {
  writeJSON(KEYS.onboarding, {});   /* a second render starts from no ledger, as the first did */
  r.before?.();
  void runFirstRun(new ScriptedSetup(r.script, r.hang), root, { providers: { ...providersHost(r.list ?? providerStates(), r.probe ?? []), ...r.host }, signins: signinsFor(), ...r.opts });
  await wait(200);
  if (r.layout) { emit('hx:window-controls', { layout: r.layout }); await frames(2); }
  if (r.start !== false) await press(root, '[data-setup="start"]', 600);
  if (r.then) await r.then(root);
  if (!r.open) (document.activeElement as HTMLElement | null)?.blur();   /* the boards draw the page at rest (an open menu keeps its focus, or it closes) */
  await frames(3);
};
const S = (tags: State['tags'], r: Run, extra: Partial<State> = {}): State => ({ tags, render: drawSetup(r), scope: '.hx-first-run', ...extra });
const DRAFTS: ReadonlySet<LaterFeature> = new Set(['drafts']);
const found = (): ProviderState[] => providerStates(FOUND);
const ollama = (): ProviderState[] => providerStates({ 'ollama.local': OLLAMA }).filter((s) => s.way === 'ollama.local');
/* the lab has no engine: the reader's answer for Try it's draft is this fixture, in the shape `feedforward.read` returns */
const READ: ReadResult = { rev: 1, stale: false, level: null, route: { provider: 'anthropic', model: 'claude-haiku-4-5' }, assumptions: [], marks: [
  { id: 'm1', at: 9, text: 'the billing helpers', kind: 'scope', reading: 'I read', question: 'I read “the billing helpers” as', options: [{ value: 'billing', label: 'the helpers in billing/', desc: '' }, { value: 'shared', label: 'the shared helpers in lib/', desc: '' }, { value: 'every', label: 'every helper billing calls', desc: '' }], guess: 'billing', free: true },
  { id: 'm2', at: 33, text: 'ship it', kind: 'missing', reading: 'I read', question: 'I read “ship it” as', options: [{ value: 'pr', label: 'Open a pull request', desc: '' }, { value: 'merge', label: 'Merge it into main', desc: '' }, { value: 'commit', label: 'Commit, don’t push', desc: '' }], guess: 'pr', free: true }
] };
/* Try it live: the draft typed in (about 1.7 s), the pause, and the read */
const onLive = async (root: HTMLElement): Promise<void> => { await onTry(root); await wait(4200); };
/* a press on a mark of the typed draft, then a pick in its reading */
const pickOn = async (root: HTMLElement, mark: number, value: string): Promise<void> => {
  const marks = (): NodeListOf<HTMLElement> => root.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]');
  for (let i = 0; i < 60 && marks().length <= mark; i++) await wait(100);   /* the marks are drawn once the read lands: a press waits for them */
  marks()[mark]?.click(); await wait(300); if (value) await press(document.body, '.k7-menu[data-floating] [data-value="' + value + '"]'); };
const reads = (r: () => Promise<ReadResult>): Partial<FirstRunOptions> => ({ reader: () => Promise.resolve({ model: true, read: (req) => r().then((x) => ({ ...x, rev: req.rev })) }) });
const onTry = async (root: HTMLElement): Promise<void> => { await press(root, '[data-setup="use"]', 700); };
/* nothing found: Claude's plan tile signs in */
const onSignin = async (root: HTMLElement): Promise<void> => { await press(root, '[data-fr-plans] [data-value="anthropic.signin"]', 700); };

export const SETUP_STATES = {
  'O-P01 hello': S(['typical', 'owner'], { script: [AT_MODELS], start: false, opts: { guided: true } }, { note: 'board O-P01: the hero logomark, "Let’s start", Skip setup (with the boopis bot’s part after it, as the board draws)' }),
  'O-P01 hello, no guide after it': S(['variant'], { script: [AT_MODELS], start: false }, { note: 'owner test 1: no provider has the boopis bot’s part yet, so the lede claims only the setup' }),
  'O-P01b the engine getting ready': S(['loading', 'owner'], { script: [AT_MODELS], hang: true, opts: { guided: true } }, { note: 'board O-P01b: the wait, the mark in its working (grid) eyes and the kit bar from the host’s figures' }),
  'O-P03 a model found': S(['variant', 'owner'], { script: [AT_MODELS], list: found(), probe: ollama() }, { note: 'board O-P03: what this computer has, Claude chosen' }),
  'O-P03b nothing found': S(['empty', 'owner'], { script: [AT_MODELS] }, { note: 'board O-P03b as the owner redrew it: the plans and the keys as tiles, the same page as Add another with no way back' }),
  'O-P03b a key open': S(['open'], { script: [AT_MODELS], then: async (root) => { await press(root, '[data-fr-keys] [data-value="google.key"]'); } }, { note: 'the owner\'s redesign: a key tile opens its field under the grid, the free models beside its primary' }),
  'O-P03b a key refused': S(['error'], {
    script: [AT_MODELS],
    host: { setKey: () => Promise.resolve({ way: 'google.key', status: 'error', code: 'hx.provider.key_rejected', detail: 'The provider did not accept that key.' } as ProviderState), remove: () => Promise.resolve(undefined as never) },
    then: async (root) => {
      await press(root, '[data-fr-keys] [data-value="google.key"]');
      const f = root.querySelector<HTMLInputElement>('#hx-fr-key');
      if (f) { f.value = 'not-a-key'; f.dispatchEvent(new Event('input', { bubbles: true })); }
      await press(root, '[data-setup="use"]', 700);
    }
  }, { note: 'QA G4, W2-02: the error under the actions with a key open; the whole step fits the smallest window' }),
  'O-P03c signing in': S(['loading', 'owner'], { script: [AT_MODELS], then: onSignin }, { note: 'board O-P03c: Claude’s sign-in waits in the browser' }),
  'O-P03d the sign-in did not finish': S(['error', 'owner'], { script: [AT_MODELS], opts: { signins: signinsFor(() => Promise.resolve(NOT_SIGNED_IN)) }, then: onSignin }, { note: 'board O-P03d: Claude Code is here and not signed in; the line to run' }),
  'O-P03e offline': S(['error', 'owner'], { script: [AT_MODELS], list: found(), probe: ollama(), opts: { online: () => false } }, { note: 'board O-P03e: the Notice over the models' }),
  'more ways (Add another)': S(['open'], { script: [AT_MODELS], list: found(), probe: ollama(), then: async (root) => { await press(root, '[data-setup="more"]'); } }),
  'Add another: a key open': S(['open'], { script: [AT_MODELS], list: found(), probe: ollama(), then: async (root) => { await press(root, '[data-setup="more"]'); await press(root, '[data-fr-keys] [data-value="moonshot.key"]'); } }, { note: '2c, derived: a key tile opens its key in place, its region beside it' }),
  'Add another: nothing signed in': S(['empty'], { script: [AT_MODELS], probe: ollama(), then: async (root) => { await press(root, '[data-setup="more"]'); } }, { note: '2c, derived: only a runtime found, so no tile says a word' }),
  'Add another: a tile hovered': S(['hover'], { script: [AT_MODELS], list: found(), probe: ollama(), then: async (root) => { await press(root, '[data-setup="more"]'); } }, { force: [{ sel: '[data-fr-plans] [data-value="xai.signin"]', state: 'hover' }] }),
  'a key in place': S(['open'], { script: [AT_MODELS], then: async (root) => { await press(root, '[data-value="google.key"]'); } }),
  'O-P04 Try it, the recording': S(['variant', 'owner'], { script: [AT_MODELS, DONE], list: found(), opts: { later: DRAFTS }, then: onLive }, { note: 'board O-P04d: the recorded example typed in with its marks; its text cannot be edited' }),
  'O-P04b Try it, a mark open (live)': S(['open', 'owner'], { script: [AT_MODELS, DONE], list: found(), opts: reads(() => Promise.resolve(READ)), open: true, then: async (root) => { await onLive(root); await pickOn(root, 1, ''); } }, { note: 'board O-P04b: the reading of “ship it” open over its mark', allow: { 'stability.render': 'a mark’s reading stands open as a floating menu, which closes when the window is resized (L-scroll-16) as the lab sets its width before the first look; the second draw keeps it' } }),
  'O-P04d Try it, a mark open (recorded)': S(['open', 'owner'], { script: [AT_MODELS, DONE], list: found(), opts: { later: DRAFTS }, open: true, then: async (root) => { await onLive(root); await pickOn(root, 1, ''); } }, { note: 'board O-P04d: the recorded example, the reading of “ship it” open', allow: { 'stability.render': 'a mark’s reading stands open as a floating menu, which closes when the window is resized (L-scroll-16) as the lab sets its width before the first look; the second draw keeps it' } }),
  'O-P04 the first mark pressed (recorded)': S(['open'], { script: [AT_MODELS, DONE], list: found(), opts: { later: DRAFTS }, open: true, then: async (root) => { await onLive(root); await pickOn(root, 0, ''); } }, { note: 'every mark answers a press: the reading of “the billing helpers”', allow: { 'stability.render': 'a mark’s reading stands open as a floating menu, which closes when the window is resized (L-scroll-16) as the lab sets its width before the first look; the second draw keeps it' } }),
  'O-P04a Try it, read live': S(['variant', 'owner'], { script: [AT_MODELS, DONE], list: found(), opts: reads(() => Promise.resolve(READ)), then: onLive }, { note: 'board O-P04a: the draft typed in and read (here a fixture in place of the engine), its marks; any mark opens its reading; no recording notice' }),
  'O-P04b Try it, picked (live)': S(['variant'], { script: [AT_MODELS, DONE], list: found(), opts: reads(() => Promise.resolve(READ)), then: async (root) => { await onLive(root); await pickOn(root, 1, 'merge'); } }, { note: 'board O-P04b/c: the pick is solid, the line says what would travel, and the question of keeping it on' }),
  'O-P04 the read failed: the recording': S(['error'], { script: [AT_MODELS, DONE], list: found(), opts: reads(() => Promise.reject(new Error('lab'))), then: onLive }, { note: 'feedforward section 13: the first read failed or timed out, so the recording stands in and says so' }),
  'O-P04c keep reading your drafts': S(['variant', 'owner'], { script: [AT_MODELS, DONE], list: found(), opts: reads(() => Promise.resolve(READ)), then: async (root) => { await onLive(root); await pickOn(root, 1, 'pr'); } }, { note: 'board O-P04c' }),
  'O-X01 pick up where we left off': S(['variant', 'owner'], { script: [AT_MODELS, DONE], start: false, opts: { later: DRAFTS, guided: true }, before: () => { markSetup('started'); saveAnswers({ model: 'Claude' }); } }, { note: 'board O-X01: setup stopped after the model, Try it next; Finish later at the foot' }),
  'O-X01 before the model': S(['variant'], { script: [AT_MODELS], start: false, opts: { guided: true }, before: () => { markSetup('started'); } }, { note: 'O-X01, derived: stopped before a model was connected, so no receipt' }),
  'O-X03 returning user': S(['variant', 'owner'], { script: [DONE], start: false, opts: { later: DRAFTS, returning: { models: ['Claude', 'ChatGPT'], bots: 4, sessions: 12 } } }, { note: 'board O-X03: the receipts, the one new thing, Show me; Turn it off at the foot' }),
  'a step stopped': S(['error'], { script: [BLOCKED] }),
  'no engine, with its install command': S(['error', 'owner'], { script: [NO_ENGINE] }, { note: 'QA G3: one sentence, the command in its Well, Check again' }),
  'close only (a tiling desktop)': S(['variant'], { script: [AT_MODELS], start: false, layout: 'close' }),
  'close, minimize, zoom (macOS)': S(['variant'], { script: [AT_MODELS], start: false, layout: 'mac' }),
  'Change models (autostart)': S(['variant'], { script: [AT_MODELS], start: false, list: found(), opts: { autostart: true, title: 'Change models' }, then: () => wait(600) }),
  'Let’s start hovered': S(['hover'], { script: [AT_MODELS], start: false }, { force: [{ sel: '[data-setup="start"]', state: 'hover' }] }),
  'Let’s start focused': S(['focus'], { script: [AT_MODELS], start: false }, { force: [{ sel: '[data-setup="start"]', state: 'focus' }] }),
  'a model row focused': S(['focus'], { script: [AT_MODELS], list: found() }, { force: [{ sel: '[data-fr-models] [aria-checked="true"]', state: 'focus' }] }),
  'the close glyph hovered': S(['hover'], { script: [AT_MODELS], start: false }, { force: [{ sel: '.hx-first-run [data-win="close"]', state: 'hover' }] })
} satisfies Record<string, State>;

export default {
  id: 'v7/first-run', title: 'First run: setup', area: 'settings', kind: 'surface', covers: ['surface:first-run'], states: SETUP_STATES
} satisfies Story;
