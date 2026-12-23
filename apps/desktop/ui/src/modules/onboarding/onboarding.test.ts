// @vitest-environment jsdom
/* The first run (modules/onboarding): its data (the model question's rows), the setup pages against a scripted
   host (no settings question, a model found and used, nothing found and the free models, a sign-in that did not finish, Skip setup, Try it), the
   ledger, and the canvas's steps. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allRows, choiceFor, foundRows, keyMeaning, keyTiles, nameOf, planTiles, primaryOf } from './model';
import { runFirstRun } from './setup';
import { percentOf } from './waits';
import { ledger, markSetup, setupMark, startParts, writeLedger } from './ledger';
import { AT_MODELS, DONE, FOUND, NO_ENGINE, NOT_SIGNED_IN, OLLAMA, REFUSED, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import { way } from '../../data/providers';
import { launchCanvas } from '../session/s0';
import { firstRunStep, handoffClock, tour } from '../session/new';
import { setProvider } from '../../data';
import type { DataProvider } from '../../data';
import type { LaunchView } from '../session/s0';
import type { WindowControls } from '../../host/window-controls';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const title = (): string => document.querySelector('#k7-setup-title')?.textContent ?? '';
beforeEach(() => { tour.beat = 0; tour.done = true; });   /* the walk through Sessions is tested on its own (tour.test.ts) */
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); });

describe('story: the first run\'s data', () => {
  it('finds what this computer has, sign-ins first', () => {
    const found = foundRows(new Map(providerStates({ ...FOUND, 'ollama.local': OLLAMA }).map((s) => [s.way, s])));
    expect(found.map((r) => [r.name, r.meaning])).toEqual([['Claude', 'Claude Code, signed in'], ['ChatGPT', 'Your ChatGPT plan, signed in'], ['Ollama', '2 models on this computer']]);
    expect(primaryOf(found[0] as never)).toBe('Use Claude');
    expect(allRows(new Map()).length).toBeGreaterThan(5);
    const k = way('anthropic.key');
    expect(k && keyMeaning(k.way)).toBe('Paste a key from the Anthropic console');
  });
  it('names the grok program as what it is, never "Sign in with Your own Grok program" or "Your Your own Grok program plan" (2c)', () => {
    const cli = way('xai.cli');
    expect(cli && nameOf(cli.entry, cli.way)).toBe('Grok program');
    const names = allRows(new Map()).map((r) => r.name + ' ' + r.meaning).join(' | ');
    expect(names).not.toMatch(/Your own|Your Your/);
    expect(allRows(new Map()).some((r) => r.way === 'xai.cli'), 'a program the person runs is found, not offered').toBe(false);
    const found = foundRows(new Map(providerStates({ 'xai.cli': { status: 'connected' } }).map((s) => [s.way, s])));
    expect(found.find((r) => r.way === 'xai.cli')).toMatchObject({ name: 'Grok program', meaning: 'Grok program, signed in' });
  });
  it('finds the person\'s own agy signed in as the Antigravity program, with Google\'s mark, and uses it by its own setup choice (ADR-0071)', () => {
    const cli = way('google.cli');
    expect(cli && nameOf(cli.entry, cli.way)).toBe('Antigravity program');
    expect(allRows(new Map()).some((r) => r.way === 'google.cli'), 'a program the person runs is found, not offered').toBe(false);
    const found = foundRows(new Map(providerStates({ 'google.cli': { status: 'connected' } }).map((s) => [s.way, s])));
    const row = found.find((r) => r.way === 'google.cli');
    expect(row).toMatchObject({ name: 'Antigravity program', meaning: 'Antigravity program, signed in', kind: 'use', model: 'gemini-pro' });
    expect(row && primaryOf(row)).toBe('Use Antigravity program');
    expect(cli && choiceFor(cli.way, ['gemini', 'antigravity-cli', 'connected'])).toBe('antigravity-cli');
    const grok = way('xai.cli');
    expect(grok && choiceFor(grok.way, ['xai', 'grok-cli', 'connected']), 'the grok program is used by its own choice too').toBe('grok-cli');
    expect(planTiles(new Map()).some((t) => t.way === 'google.cli'), 'never a plan to sign in to here').toBe(false);
  });
  it('Add another\'s tiles: the four plans in order, and one key tile per lab, a region\'s own key folded into its lab (2c)', () => {
    expect(planTiles(new Map()).map((t) => [t.name, t.entry])).toEqual([['Claude', 'anthropic'], ['ChatGPT', 'openai'], ['SuperGrok', 'xai'], ['GitHub Copilot', 'github-copilot']]);
    const keys = keyTiles(new Map());
    const names = keys.map((t) => t.name);
    expect(names.filter((n) => n === 'Moonshot')).toHaveLength(1);
    expect(names.filter((n) => n === 'MiniMax')).toHaveLength(1);
    expect(names.some((n) => /China/.test(n))).toBe(false);
    expect(keys.find((t) => t.entry === 'moonshot')?.regions).toEqual([{ way: 'moonshot.key', label: 'International' }, { way: 'moonshot.key-cn', label: 'China' }]);
    expect(names).toEqual(['Anthropic', 'OpenAI', 'Gemini', 'OpenRouter', 'DeepSeek', 'xAI', 'Z.ai', 'Moonshot', 'MiniMax']);
    const on = new Map(providerStates({ ...FOUND, 'minimax.key-cn': { status: 'connected' } }).map((s) => [s.way, s]));
    expect(planTiles(on).filter((t) => t.word === 'Signed in').map((t) => t.name)).toEqual(['Claude', 'ChatGPT']);
    expect(planTiles(on).find((t) => t.name === 'Claude')?.kind).toBe('use');
    expect(keyTiles(on).find((t) => t.entry === 'minimax')).toMatchObject({ way: 'minimax.key-cn', kind: 'use', word: 'Connected' });
    const kept = new Map(providerStates({ 'deepseek.key': { status: 'saved' } }).map((x) => [x.way, x]));
    expect(keyTiles(kept).find((t) => t.entry === 'deepseek')).toMatchObject({ kind: 'use', word: 'Saved' });
    expect(foundRows(kept).map((r) => r.way)).toEqual(['deepseek.key']);
    const cn = way('moonshot.key-cn');
    expect(cn && nameOf(cn.entry, cn.way), 'a region\'s key said by its region where it stands as a row').toBe('Moonshot (China)');
  });
  it('says the unpack\'s figure only from the host\'s own numbers', () => {
    expect(percentOf({ step: 'runtime', phase: 'unpack', read: 62, total: 100 } as never)).toBe('62%');
    expect(percentOf({ step: 'runtime', phase: 'unpack', read: null, total: null } as never)).toBe('');
  });
});

describe('scene: the setup pages', { timeout: 15000 }, () => {
  it('hello, then the model question: no settings screen (the host applies them with no question, owner test 1)', async () => {
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await flush();
    expect(title()).toBe('Hi, I’m boopis');
    expect(document.querySelector('.k7-setup')?.getAttribute('data-enter'), 'hello builds up the first time').toBe('hello');
    /* the window is undecorated: the page carries a drag strip and the window's glyphs */
    expect(document.querySelector('.hx-first-run > .hx-fr__bar')?.getAttribute('data-tauri-drag-region')).toBe('deep');
    expect(document.querySelectorAll('.hx-first-run [data-win-group] [data-win]').length).toBe(3);
    press('[data-setup="start"]'); await flush();
    expect(host.answers[0]).toBeNull();
    expect(document.querySelector('[data-setup="apply"], [data-setup="decline"]')).toBeNull();
    expect(title()).toBe('A model to think with');
    expect(document.querySelector('[data-fr-models] [aria-checked="true"]')?.textContent).toContain('Claude');
    press('[data-setup="use"]'); await flush();
    expect(host.answers[1]).toEqual({ form_id: 'setup.ladder', cancelled: false, values: { choice: 'claude-subscription' }, secrets: {} });
    expect(document.querySelector('.hx-first-run'), 'the app opens after the model').toBeNull();
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
  });
  it('nothing found: the tile page, the plans and the keys with no box and no way back; "Use the free models" answers free', async () => {
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates()), signins: signinsFor(), windowControls: controls, autostart: true });
    await flush();
    expect(document.querySelector('[data-kit~="SetupPage"]')?.hasAttribute('data-flow'), 'no scroll box of its own').toBe(true);
    expect(document.querySelector('[data-fr-models="offer"] [data-kit~="Block"], [data-fr-models] [data-kit~="OptionRow"]'), 'no boxed list').toBeNull();
    expect([...document.querySelectorAll('[data-fr-plans] .k7-tiles__lab')].map((t) => t.getAttribute('data-value'))).toEqual(['anthropic.signin', 'openai.signin', 'xai.signin', 'github-copilot.signin']);
    expect(document.querySelectorAll('[data-fr-plans] .k7-tiles__lab [data-lab]').length, 'each plan its lab\'s real mark').toBe(4);
    expect(document.querySelectorAll('[data-fr-keys] .k7-tiles__lab').length).toBe(keyTiles(new Map()).length);
    expect(document.querySelector('[data-fr-keys]')?.hasAttribute('data-compact'), 'the keys are compact tiles').toBe(true);
    expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('Use a plan you already pay for, or a key. Nothing is signed in on this computer yet.');
    expect(document.querySelector('[data-fr-models="offer"]')?.hasAttribute('data-enter'), 'the step comes in as every step does, the tiles do not stagger on top of it').toBe(false);
    expect(document.querySelector('[data-setup="back"]'), 'nothing to go back to').toBeNull();
    expect(document.querySelector('[data-setup="use"]'), 'no primary until a key is open').toBeNull();
    expect([...document.querySelectorAll('.k7-setup__acts [data-setup]')].map((b) => b.getAttribute('data-setup'))).toEqual(['free']);
    expect(document.querySelector('.k7-setup [data-setup="skip"]')).toBeNull();
    press('[data-setup="free"]'); await flush();
    expect(host.answers.at(-1)).toEqual({ form_id: 'setup.ladder', cancelled: false, values: { choice: 'free' }, secrets: {} });
  });
  it('nothing found: a key tile opens its field under the grid with the primary beside the free models, a plan tile signs in, a second press shuts the field', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates()), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-fr-keys] [data-value="google.key"]'); await flush();
    const field = document.querySelector('.hx-fr__add > .hx-fr__keyin #hx-fr-key');
    expect(field, 'the field is the last part of the page body, under the grid').toBeTruthy();
    expect(document.querySelector('.hx-fr__add')?.lastElementChild?.className).toContain('hx-fr__keyin');
    expect(document.querySelector('[data-fr-keys] [data-value="google.key"]')?.getAttribute('aria-expanded')).toBe('true');
    expect([...document.querySelectorAll('.k7-setup__acts [data-setup]')].map((b) => b.getAttribute('data-setup'))).toEqual(['use', 'free']);
    expect(document.querySelector('[data-setup="use"]')?.textContent).toBe('Use Gemini');
    press('[data-fr-keys] [data-value="google.key"]'); await flush();
    expect(document.querySelector('#hx-fr-key')).toBeNull();
    press('[data-fr-plans] [data-value="github-copilot.signin"]'); await flush();
    expect(document.querySelector('.k7-setup__lede')?.textContent).toContain('Finish signing in');
  });
  it('nothing found: the error is the page\'s own line under the actions (G4), and the tiles stay', async () => {
    const host = providersHost(providerStates());
    host.setKey = () => Promise.resolve({ status: 'error', code: 'hx.provider.key_rejected', detail: 'The provider did not accept that key.' } as never);
    host.remove = () => Promise.resolve(undefined as never);
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: host, signins: signinsFor(), windowControls: controls, autostart: true });
    await flush();
    press('[data-fr-keys] [data-value="google.key"]'); await flush();
    const f = document.querySelector<HTMLInputElement>('#hx-fr-key')!;
    f.value = 'x'; f.dispatchEvent(new Event('input', { bubbles: true })); await flush();
    press('[data-setup="use"]'); await flush();
    expect(document.querySelector('.k7-setup__alert')?.textContent).toContain('The provider did not accept that key.');
    expect(document.querySelector('.k7-setup__acts')?.nextElementSibling?.className, 'under the actions').toContain('k7-setup__alert');
    expect(document.querySelector('[data-fr-keys] [data-value="google.key"]')?.getAttribute('aria-expanded'), 'its field stays open').toBe('true');
    expect(document.querySelectorAll('[data-fr-plans] .k7-tiles__lab').length).toBe(4);
  });
  it('a plan this engine cannot run is not offered, found or not (QA F2)', async () => {
    const none = { 'anthropic.signin': { status: 'error' as const, code: 'hx.setup.subscription_unavailable', detail: 'Not available in this build.' } };
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(none)), signins: signinsFor(), windowControls: controls, autostart: true });
    await flush();
    const plans = [...document.querySelectorAll('[data-fr-plans] .k7-tiles__lab')].map((r) => r.getAttribute('data-value'));
    expect(plans).not.toContain('anthropic.signin');
    expect(plans[0]).toBe('openai.signin');
    expect(document.querySelector('[data-fr-plans]')?.textContent).not.toMatch(/Claude/);
  });
  it('a key way asks for the key in place, and the primary waits for it', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS]), document.body, { providers: providersHost(providerStates()), signins: signinsFor(), windowControls: controls, autostart: true });
    await flush();
    press('[data-value="google.key"]'); await flush();
    expect(document.querySelector('#hx-fr-key')).toBeTruthy();
    expect(document.querySelector<HTMLButtonElement>('[data-setup="use"]')?.disabled).toBe(true);
    const f = document.querySelector<HTMLInputElement>('#hx-fr-key')!;
    f.value = 'k'; f.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.querySelector<HTMLButtonElement>('[data-setup="use"]')?.disabled).toBe(false);
  });
  describe('a key is checked (QA G4)', () => {
    /** the key step with Gemini's key typed, and a provider whose answer waits until `answer` is called */
    const checking = async (): Promise<{ answer: (s: { status: string; code?: string; detail?: string }) => Promise<void>; calls: string[] }> => {
      const calls: string[] = [];
      let answer: (s: never) => void = () => undefined;
      const host = providersHost(providerStates());
      host.setKey = (w: string) => { calls.push('set ' + w); return new Promise((r) => { answer = r as never; }); };
      host.remove = (w: string) => { calls.push('remove ' + w); return Promise.resolve(undefined as never); };
      void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: host, signins: signinsFor(), windowControls: controls, autostart: true });
      await flush();
      press('[data-value="google.key"]'); await flush();
      const field = document.querySelector<HTMLInputElement>('#hx-fr-key')!;
      field.value = 'not-a-key'; field.dispatchEvent(new Event('input', { bubbles: true })); await flush();
      press('[data-setup="use"]'); await tick(10);
      return { calls, answer: async (s) => { answer(s as never); await flush(); } };
    };
    it('while it is checked the primary is the Button\'s busy state, still focusable, and a second press does not send the key again', async () => {
      const { calls } = await checking();
      const go = document.querySelector<HTMLButtonElement>('[data-setup="use"]')!;
      expect(go.hasAttribute('data-busy')).toBe(true);
      expect(go.getAttribute('aria-busy')).toBe('true');
      expect(go.disabled, 'not natively disabled: it keeps its focus').toBe(false);
      go.click(); go.click(); await tick(10);
      expect(calls).toEqual(['set google.key']);
    });
    it('a refused key shows its line under the actions, not between the lede and the card, and the card has not moved in the tree', async () => {
      const before = (): string[] => [...document.querySelector('.k7-setup')!.children].map((c) => c.className.split(' ')[0] ?? '');
      const { answer, calls } = await checking();
      const during = before();
      await answer({ status: 'error', code: 'hx.provider.key_rejected', detail: 'The provider did not accept that key.' });
      expect(calls).toEqual(['set google.key']);
      expect(document.querySelector('.k7-setup__alert')?.textContent).toContain('The provider did not accept that key.');
      expect(document.querySelector('.k7-setup__notice'), 'no banner between the lede and the card').toBeNull();
      expect(before().filter((c) => c !== 'k7-setup__alert'), 'the same parts in the same order as while it was checked').toEqual(during);
      expect(document.querySelector('[data-setup="use"]')?.hasAttribute('data-busy')).toBe(false);
    });
  });
  it('Add another: the page holds the plans and the keys as tiles; a key tile opens its key in place, a plan tile signs in', async () => {
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, autostart: true });
    await flush();
    press('[data-setup="more"]'); await flush();
    const page = document.querySelector('[data-kit~="SetupPage"]');
    expect(page?.hasAttribute('data-flow'), 'no scroll box of its own').toBe(true);
    expect([...document.querySelectorAll('[data-fr-plans] .k7-tiles__lab')].map((t) => t.querySelector('.k7-tiles__name')?.textContent)).toEqual(['Claude', 'ChatGPT', 'SuperGrok', 'GitHub Copilot']);
    expect(document.querySelectorAll('[data-fr-plans] [data-lab]').length, 'every plan tile has its lab\'s mark').toBe(4);
    expect(document.querySelector('[data-fr-plans] [data-value="anthropic.signin"]')?.textContent).toContain('Signed in');
    expect(document.querySelector('[data-fr-models="all"]')?.hasAttribute('data-enter'), 'it comes in when opened').toBe(true);
    press('[data-fr-keys] [data-value="moonshot.key"]'); await flush();
    expect(document.querySelector('[data-fr-models="all"]')?.hasAttribute('data-enter'), 'a redraw stands still').toBe(false);
    expect(document.querySelector('[data-fr-keys] [data-value="moonshot.key"]')?.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('#hx-fr-key')).toBeTruthy();
    expect(document.querySelector('[data-fr-region]')?.textContent).toContain('China');
    expect(document.querySelector<HTMLButtonElement>('[data-setup="use"]')?.textContent).toBe('Use Moonshot');
    expect(document.querySelector<HTMLButtonElement>('[data-setup="use"]')?.disabled).toBe(true);
    press('[data-fr-keys] [data-value="moonshot.key"]'); await flush();
    expect(document.querySelector('#hx-fr-key'), 'a second press closes it').toBeNull();
    press('[data-fr-plans] [data-value="github-copilot.signin"]'); await flush();
    expect(document.querySelector('.k7-setup__lede')?.textContent).toContain('Finish signing in');
  });
  describe('a host-run sign-in opens its page only on the lab\'s own host', () => {
    const start = async (way: string, url: string): Promise<{ opened: string[]; cancelled: string[] }> => {
      const opened: string[] = [], cancelled: string[] = [];
      const providers = { ...providersHost(providerStates(FOUND)), signinStart: () => Promise.resolve({ verification_url: url, user_code: 'ABCD-1234', expires_at: null } as never), signinCancel: (w: string) => { cancelled.push(w); return Promise.resolve(); } };
      const signins = { ...signinsFor(), open: (u: string) => { opened.push(u); return Promise.resolve(); } };
      void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers, signins, windowControls: controls, autostart: true });
      await flush();
      press('[data-setup="more"]'); await flush();
      press(`[data-fr-plans] [data-value="${way}"]`); await flush();
      return { opened, cancelled };
    };
    it('on the lab\'s host: opened', async () => {
      const r = await start('github-copilot.signin', 'https://github.com/login/device');
      expect(r.opened).toEqual(['https://github.com/login/device']);
      expect(document.querySelector('.k7-setup__lede')?.textContent).toContain('Finish signing in');
    });
    it('a look-alike host: not opened, the sign-in is cancelled, one line and Try again', async () => {
      const r = await start('github-copilot.signin', 'https://github.com.evil.test/login/device');
      expect(r.opened).toEqual([]);
      expect(r.cancelled).toEqual(['github-copilot.signin']);
      expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('The sign-in page was not on github.com and was not opened.');
      expect(document.querySelector('[data-setup="reopen"]')?.textContent).toBe('Try again');
    });
    it('a computer with no browser launcher: the plain line, never the launcher\'s text or the address', async () => {
      const cancelled: string[] = [];
      const providers = { ...providersHost(providerStates(FOUND)), signinStart: () => Promise.resolve({ verification_url: 'https://github.com/login/device', user_code: 'ABCD-1234', expires_at: null } as never), signinCancel: (w: string) => { cancelled.push(w); return Promise.resolve(); } };
      const signins = { ...signinsFor(), open: () => Promise.reject(new Error('Launcher "gio" "open" "https://github.com/login/device" failed with ExitStatus(unix_wait_status(32512))')) };
      void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers, signins, windowControls: controls, autostart: true });
      await flush();
      press('[data-setup="more"]'); await flush();
      press('[data-fr-plans] [data-value="github-copilot.signin"]'); await flush();
      expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('The browser did not open.');
      expect(cancelled).toEqual(['github-copilot.signin']);
      expect(document.querySelector('[data-setup="reopen"]')?.textContent).toBe('Try again');
    });
    it('plain http, or another lab\'s host: not opened', async () => {
      expect((await start('github-copilot.signin', 'http://github.com/login/device')).opened).toEqual([]);
      document.body.replaceChildren();
      expect((await start('xai.signin', 'https://github.com/login/device')).opened).toEqual([]);
    });
  });
  it('Claude Code not signed in: the line to run in a terminal, and Check again', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS]), document.body, { providers: providersHost(providerStates()), signins: signinsFor(() => Promise.resolve(NOT_SIGNED_IN)), windowControls: controls, autostart: true });
    await flush();
    press('[data-fr-plans] [data-value="anthropic.signin"]'); await flush();
    expect(document.querySelector('.k7-setup__lede')?.textContent).toContain('isn’t signed in');
    expect(document.querySelector('[data-kit~="Well"]')?.textContent).toContain('claude auth login');
    expect(document.querySelector('[data-setup="recheck"]')).toBeTruthy();
  });
  it('offline: the Notice over the models, with Try again', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, autostart: true, online: () => false });
    await flush();
    expect(document.querySelector('[data-kit~="Notice"]')?.textContent).toContain('No internet right now.');
  });
  it('Skip setup runs the host\'s steps, puts the model off and still goes on to the Sessions part (owner, 15 Dec)', async () => {
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates()), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="skip"]'); await flush();
    expect(host.answers.at(-1)).toEqual({ form_id: 'setup.ladder', cancelled: false, values: { choice: 'later' }, secrets: {} });
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(ledger().sessions).toBe('careful');
  });
  it('Try it shows only with `drafts`, after the model, and its reading opens the question of keeping it on', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, later: new Set(['drafts']) });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
    expect(title()).toBe('One thing boopis does differently');
    expect(document.querySelector('[data-kit~="Notice"]')?.textContent).toContain('Recorded example.');
    const marks = (): NodeListOf<HTMLElement> => document.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]');
    for (let i = 0; i < 80 && marks().length < 2; i++) await tick(100);   /* the recording typed in (with its pause), then read */
    document.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')[1]?.click(); await tick(50);
    document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="pr"]')?.click(); await flush();
    expect(title()).toBe('Keep reading your drafts?');
  });
});

/* QA on 0.1.10: the first run dead-ended (G1, G2) and a relaunch began again at the welcome (G5) */
describe('scene: the first run never dead-ends', { timeout: 15000 }, () => {
  const open = (host: ScriptedSetup, states = providerStates(FOUND)): void => { void runFirstRun(host, document.body, { providers: providersHost(states), signins: signinsFor(), windowControls: controls }); };
  it('Skip lands in the app from every step: the welcome, the model question, no engine, a refused model', async () => {
    for (const [name, script, step] of [['welcome', [AT_MODELS, DONE], null], ['model', [AT_MODELS, DONE], 'start'], ['no engine', [NO_ENGINE], 'start']] as const) {
      document.body.replaceChildren(); localStorage.clear();
      open(new ScriptedSetup([...script]));
      await flush();
      if (step) { press('[data-setup="' + step + '"]'); await flush(); }
      press('[data-setup="skip"]'); await flush();
      expect(document.querySelector('.hx-first-run'), name).toBeNull();
      expect(setupMark(), name).toBe('skipped');
    }
  });
  it('a model the engine refuses: the choice is dropped, the question comes back with one sentence, and that way is not offered again', async () => {
    const host = new ScriptedSetup([AT_MODELS, REFUSED, AT_MODELS, DONE]);
    open(host);
    await flush();
    press('[data-setup="start"]'); await flush();
    expect(document.querySelector('[data-fr-models] [aria-checked="true"]')?.textContent).toContain('Claude');
    press('[data-setup="use"]'); await flush(); await flush();
    expect(host.reopened).toBe(1);
    expect(title()).toBe('A model to think with');
    expect(document.querySelector('.k7-setup__alert')?.textContent?.trim()).toBe('This engine does not include the Claude subscription.');
    expect(document.querySelector('[data-fr-models]')?.textContent).not.toContain('Claude Code, signed in');
    expect(document.querySelector('[data-setup="retry"]'), 'never Try again alone').toBeNull();
  });
  it('a skipped setup opens the app on the next launch; one started asks to pick up (O-X01), then resumes at the host\'s step, not the welcome', async () => {
    markSetup('skipped');
    open(new ScriptedSetup([AT_MODELS]));
    await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    document.body.replaceChildren(); localStorage.clear();
    markSetup('started');
    open(new ScriptedSetup([AT_MODELS, DONE]));
    await flush();
    expect(title()).toBe('Pick up where we left off?');
    press('[data-setup="pickup"]'); await flush();
    expect(title()).toBe('A model to think with');
  });
});

describe('scene: the ledger and the canvas', () => {
  it('starts the parts after setup, and nothing on a computer set up before', () => {
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
    startParts(false); expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
    writeLedger({ bots: 'later' }); expect(ledger().bots).toBe('later');
  });
  const V: LaunchView = { folder: 'boopis', model: 'opus', effort: 'Default', effortTicks: 3, careful: 'auto_edits', fellBack: false, worktree: true, waiting: [] };
  it('asks how careful with the four steps and the recommended one, and says the pick', () => {
    const seen: string[] = [];
    const c = launchCanvas({ ...V, firstRun: { step: 'careful' } }, { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined, firstRun: (w, v) => { seen.push(w + ':' + v); } });
    expect(c.querySelector('.ss-new__h')?.textContent).toBe('How careful should sessions be?');
    expect(c.querySelectorAll('[data-first-careful]').length).toBe(4);
    expect(c.querySelector('[aria-checked="true"]')?.textContent).toContain('recommended');
    c.querySelector<HTMLElement>('[data-first-careful="supervised"]')?.click();
    c.querySelector<HTMLElement>('[data-first="careful"]')?.click();
    expect(seen).toEqual(['pick:supervised', 'careful:auto_edits']);
  });
  it('"You\'re set" keeps the launch row and offers three ways to start; the hand-off counts down with no Later (owner, 15 Dec)', () => {
    const r = launchCanvas({ ...V, firstRun: { step: 'ready' } }, { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined });
    expect(r.querySelectorAll('[data-first="suggest"]').length).toBe(3);
    expect(r.querySelector('[data-launch="careful"]')).toBeTruthy();
    const h = launchCanvas({ ...V, firstRun: { step: 'handoff', count: 3 } }, { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined });
    expect(h.textContent).toContain('Opening Bots in 3 s');
    expect(h.querySelector('[data-first="later"]')).toBeNull();
  });
  it('walks the canvas in order with no folder step (owner, 15 Dec): how careful, Ready, then the hand-off once Ready has stood its while', () => {
    setProvider({ onboarding: { answer: () => Promise.resolve() } } as unknown as DataProvider);
    try {
      startParts(false);
      expect(firstRunStep({ folder: null, model: 'opus' }, { count: 3 }), 'no folder: still how careful').toEqual({ step: 'careful' });
      expect(firstRunStep(V, { count: 3 })).toEqual({ step: 'careful' });
      writeLedger({ sessions: 'ready' });
      handoffClock.due = false;
      expect(firstRunStep(V, { count: 3 }), 'Ready stands first').toEqual({ step: 'ready' });
      handoffClock.due = true;
      expect(firstRunStep(V, { count: 2 })).toEqual({ step: 'handoff', count: 2 });
      writeLedger({ bots: 'later' });
      expect(firstRunStep(V, { count: 2 }), 'put off before: the hand-off still comes').toEqual({ step: 'handoff', count: 2 });
      writeLedger({ sessions: 'done' });
      expect(firstRunStep(V, { count: 2 })).toBeNull();
    } finally { handoffClock.due = false; }
  });
});
