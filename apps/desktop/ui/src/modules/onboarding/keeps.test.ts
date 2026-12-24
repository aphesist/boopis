// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { DataProvider, OnboardingSource } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { AddConnector, ConnectorEnd } from '../../data/places';
import type { WindowControls } from '../../host/window-controls';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { AT_MODELS, DONE, OLLAMA, ScriptedSetup, providerStates, providersHost, signinsFor } from '../../lab/onboarding-fixtures';
import { addInChat, againInChat, drawRowWith } from './add-step';
import { botsAt, mountBotsPart } from './bots';
import { S } from './chat-state';
import { writeLedger } from './ledger';
import { runFirstRun } from './setup';

type Live = DataProvider & { onboarding: OnboardingSource };
const tick = (ms = 30): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const host = (): Live => boardFirstRunBots(false)(createMockProvider({ simulate: false })) as Live;
let box: HTMLElement;
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); document.body.innerHTML = '<div></div>'; box = document.body.firstElementChild as HTMLElement; });
afterEach(() => { document.body.replaceChildren(); });

describe('the boopis bot’s part', () => {
  it('an exchange on show is changed in place: the orbs that stay are the same ones', async () => {
    setProvider(host());
    botsAt('goals', { goals: [] });
    mountBotsPart(box, { ask: () => undefined, redraw: () => undefined }); await tick();
    const orbs = (): Element[] => [...box.querySelectorAll('[data-ob="goals"] orb-avatar')], was = orbs();
    expect(was.length).toBeGreaterThan(2);
    box.querySelector<HTMLElement>('.k7-tiles__tile[data-value="Code and reviews"]')?.click(); await tick();
    expect(box.querySelector('[data-tiles-act]')?.getAttribute('aria-disabled')).not.toBe('true');
    expect(orbs().filter((o) => was.includes(o)).length).toBeGreaterThanOrEqual(was.length - 1);
  });
});

describe('the store row’s add in the chat', () => {
  const offer = { id: 'context7', name: 'Context7', why: 'For kai.', bots: ['kai'] };
  beforeEach(() => { setProvider(host()); S.conn = { state: 'idle', why: '' }; });
  it('one that runs is never started twice, and one the chat left unanswered is put down', () => {
    const add = vi.fn<AddConnector>(() => new Promise(() => undefined)), off = drawRowWith(() => undefined);
    addInChat(add, offer, box); addInChat(add, offer, box);
    expect(add).toHaveBeenCalledTimes(1);
    S.conn = { state: 'busy', why: '' };
    off();
    expect(S.conn.state).toBe('idle');
    const again = drawRowWith(() => undefined);
    addInChat(add, offer, box);
    expect(add).toHaveBeenCalledTimes(2);
    again();
  });
  it('a test that names no cause keeps the cause the row already gives', async () => {
    let end: Omit<ConnectorEnd, 'state'> = { broken: 'It did not answer.', unsure: true };
    const base = host(), src = { ...base.onboarding, installed: () => Promise.resolve(end) } as unknown as OnboardingSource;
    setProvider({ ...base, onboarding: src, bots: { ...base.bots, snapshot: () => ({ bots: [{ id: 'kai', name: 'kai' }], threads: {} }) } as never });
    S.conn = { state: 'broken', why: 'The key was refused.' };
    againInChat(src, offer, 'test'); await tick();
    expect(S.conn).toEqual({ state: 'broken', why: 'The key was refused.' });
    end = { broken: 'The key has expired.' };
    againInChat(src, offer, 'test'); await tick();
    expect(S.conn).toEqual({ state: 'broken', why: 'The key has expired.' });
  });
});

describe('setup', () => {
  it('a runtime on this computer is set as the model, and the question of tiers is left unanswered', async () => {
    const setup = new ScriptedSetup([AT_MODELS, DONE]), providers = providersHost(providerStates({ 'ollama.local': OLLAMA })), used: string[] = [];
    providers.useLocal = (id) => { used.push(id); return Promise.resolve({ detail: 'Using qwen3.' } as never); };
    providers.testEndpoint = () => Promise.resolve({ models: ['qwen3'] } as never);
    providers.addEndpoint = () => { used.push('endpoint'); return Promise.resolve(undefined as never); };
    localStorage.clear();
    void runFirstRun(setup, document.body, { providers, signins: signinsFor(), windowControls: { attach: () => () => undefined } as unknown as WindowControls, autostart: true });
    await tick(400);
    document.querySelector<HTMLElement>('[data-setup="use"]')?.click(); await tick(300);
    expect(used).toHaveLength(1);
    expect(setup.answers.at(-1)).toEqual({ form_id: 'setup.ladder', cancelled: true, values: {}, secrets: {} });
  });
  it('a key typed is forgotten as soon as the host has it, even when what follows fails', async () => {
    const setup = new ScriptedSetup([AT_MODELS, DONE]), providers = providersHost(providerStates()), advance = setup.advance.bind(setup);
    setup.advance = (a) => (a && 'values' in a && a.form_id === 'setup.ladder' ? Promise.reject(new Error('The engine did not start.')) : advance(a));
    providers.setKey = () => Promise.resolve({ status: 'connected' } as never);
    localStorage.clear();
    void runFirstRun(setup, document.body, { providers, signins: signinsFor(), windowControls: { attach: () => () => undefined } as unknown as WindowControls, autostart: true });
    await tick(400);
    document.querySelector<HTMLElement>('[data-fr-keys] [data-value="google.key"]')?.click(); await tick(300);
    const field = (): HTMLInputElement | null => document.querySelector('#hx-fr-key'), use = (): HTMLElement | null => document.querySelector('[data-setup="use"]');
    const f = field() as HTMLInputElement;
    f.value = 'k-example'; f.dispatchEvent(new Event('input', { bubbles: true })); await tick(100);
    use()?.click(); await tick(400);
    document.querySelector<HTMLElement>('[data-fr-keys] [data-value="google.key"]')?.click(); await tick(300);
    expect(document.querySelector('.hx-first-run')?.innerHTML).not.toContain('k-example');
    expect([field()?.value ?? '', use()?.hasAttribute('disabled') ?? true]).toEqual(['', true]);
  });
});
