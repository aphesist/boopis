// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { AT_MODELS, DONE, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import type { ProviderState } from '../../host/providers-bridge';
import type { WindowControls } from '../../host/window-controls';
import { setupMark } from './ledger';
import { runFirstRun } from './setup';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const title = (): string => document.querySelector('#k7-setup-title')?.textContent ?? '';
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe('scene: Skip setup while the host is at work', () => {
  it('Skip setup is answered at once, waits for what the host is doing, and asks for nothing twice', async () => {
    let through: (s: typeof DONE) => void = () => undefined;
    const host = new ScriptedSetup([DONE]);
    const next = host.advance.bind(host);
    host.advance = (a) => (host.answers.length ? next(a) : (host.answers.push(a), new Promise((r) => { through = r; })));
    let opened = false;
    void runFirstRun(host, document.body, { providers: providersHost(providerStates()), signins: signinsFor(), windowControls: controls }).then(() => { opened = true; });
    await flush();
    press('[data-setup="start"]'); await tick();
    press('[data-setup="skip"]');
    expect(title(), 'before the host has said anything').toBe('Getting boopis ready');
    expect(document.querySelector('.k7-setup:not(.k7-setup--out) .k7-status__phrase')?.firstChild?.textContent).toBe('Waiting for boopis’s engine');
    expect(document.querySelector('.k7-setup:not(.k7-setup--out) [data-setup]')).toBeNull();
    expect(setupMark(), 'a relaunch now does not ask again').toBe('skipped');
    await flush();
    expect([opened, host.answers.length], 'the app does not open under a step that runs').toEqual([false, 1]);
    through(AT_MODELS); await flush();
    expect(host.answers.slice(1)).toEqual([{ form_id: 'setup.ladder', cancelled: false, values: { choice: 'later' }, secrets: {} }]);
    expect(opened).toBe(true);
  });
  it('Skip setup while a key is checked waits for the answer and leaves with the model put off', async () => {
    let answer: (s: ProviderState) => void = () => undefined;
    const host = new ScriptedSetup([AT_MODELS, DONE]);
    const providers = { ...providersHost(providerStates()), setKey: () => new Promise<ProviderState>((r) => { answer = r; }) };
    let opened = false;
    void runFirstRun(host, document.body, { providers, signins: signinsFor(), windowControls: controls }).then(() => { opened = true; });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-fr-keys] [data-value="google.key"]'); await tick();
    const field = document.querySelector<HTMLInputElement>('input#hx-fr-key, #hx-fr-key input');
    if (field) { field.value = 'AIza-made-up'; field.dispatchEvent(new Event('input', { bubbles: true })); }
    press('[data-setup="use"]'); await tick();
    press('[data-setup="skip"]'); await flush();
    expect([title(), opened]).toEqual(['Getting boopis ready', false]);
    answer({ ...providerStates().find((s) => s.way === 'google.key'), status: 'error', code: 'hx.provider.key_rejected', detail: 'no' } as ProviderState); await flush();
    expect(opened).toBe(true);
    expect(host.answers.at(-1)).toMatchObject({ values: { choice: 'later' } });
  });
});
