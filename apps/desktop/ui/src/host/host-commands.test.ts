// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from './bindings';

const host = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown> | undefined][], answers: {} as Record<string, unknown>, strict: false, heard: new Map<string, (e: { payload: unknown }) => void>() }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: (command: string, args?: Record<string, unknown>) => { host.calls.push([command, args]); return host.strict && !(command in host.answers) ? Promise.reject({ code: 'hx.host.os', message: 'not in this test' }) : Promise.resolve(host.answers[command] ?? null); } }));
vi.mock('./change-models', () => ({ changeModels: () => { host.calls.push(['change models', undefined]); return Promise.resolve(); } }));
vi.mock('@tauri-apps/api/event', () => ({ listen: (name: string, cb: (e: { payload: unknown }) => void) => { host.heard.set(name, cb); return Promise.resolve(() => undefined); } }));

import { chooseAnotherModel } from './live/forms';
import { createMockProvider } from '../data/mock-provider';
import { GatewayClient } from './gateway';
import { createLiveProvider } from './live-provider';
import { showStartupFailure } from './notice';
import { displayFacts, saveGpuChoice } from './renderer';
import { tauriRoomsBridge } from './rooms-bridge';
import { providerSigninBridge } from './signin-card';
import { tauriStoreBridge } from './store-bridge';
import { FakeHost } from './testing';
import { groundWriter } from './window-ground';

const said = (command: string): (Record<string, unknown> | undefined)[] => host.calls.filter((c) => c[0] === command).map((c) => c[1]);
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
beforeEach(() => { host.calls.length = 0; host.answers = {}; host.strict = false; host.heard.clear(); });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('one setting saved never loses another', () => {
  const kept = { gpu: 'integrated', window_theme: 'dark', other: 'as it was' } as unknown as AppSettings;
  it('the window\'s theme is written over the settings as the host has them now', async () => {
    host.answers['app_settings_get'] = kept;
    await groundWriter(undefined, () => 'light')();
    expect(said('app_settings_set')).toEqual([{ settings: { ...kept, window_theme: 'light' } }]);
  });
  it('and so is the GPU choice', async () => {
    await saveGpuChoice(kept, 'dedicated');
    expect(said('app_settings_set')).toEqual([{ settings: { ...kept, gpu: 'dedicated' } }]);
  });
});

describe('the start that found no engine', () => {
  it('asks the host for the install command as the person\'s own look at it, and shows it', async () => {
    host.answers['hermes_status'] = { installed: false };
    host.answers['hermes_install'] = { command: 'curl -fsSL https://example.invalid/install.sh | bash' };
    const root = showStartupFailure(new Error('x'));
    await settle();
    expect(said('hermes_install')).toEqual([{ consent: true }]);
    expect(root.textContent).toContain('install.sh');
  });
});

describe('what a sign-in hears', () => {
  it('is the end of its own way, never another\'s', async () => {
    const ends: unknown[] = [];
    await providerSigninBridge('xai.signin').onEnd((e) => { ends.push(e.outcome); });
    const fire = host.heard.get('provider-signin-event');
    fire?.({ payload: { way: 'openai.signin', outcome: 'denied', message: null } });
    expect(ends).toEqual([]);
    fire?.({ payload: { way: 'xai.signin', outcome: 'signed_in', message: null } });
    expect(ends).toEqual(['signed_in']);
  });
});

describe('what a person chose reaches the host as chosen', () => {
  it('a room message waits for the running turn unless it is sent now', async () => {
    host.answers['room_send'] = { status: 'held', event_id: '', held: [] };
    await tauriRoomsBridge().send('r1', 'hello', false);
    await tauriRoomsBridge().send('r1', 'hello', true);
    expect(said('room_send').map((a) => a?.['now'])).toEqual([false, true]);
  });
  it('waiting out a limit changes no model; only choosing another asks for one', async () => {
    await chooseAnotherModel('wait');
    expect(said('change models')).toHaveLength(0);
    await chooseAnotherModel('choose');
    expect(said('change models')).toHaveLength(1);
  });
  it('removing an item deletes its saved keys only when that was asked', async () => {
    await tauriStoreBridge().uninstall('boopis:x', false);
    await tauriStoreBridge().uninstall('boopis:x', true);
    expect(said('store_uninstall').map((a) => a?.['deleteCredentials'])).toEqual([false, true]);
  });
});

describe('the graphics card the page sees', () => {
  it('is unknown, not a crash, where asking for it fails', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('no context'); });
    expect(displayFacts()).toMatchObject({ glRenderer: null, glVendor: null });
  });
});

describe('"Always allow" in a session', () => {
  it('keeps one exception, as a draft for its owner to finish, against the rules as they are', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    host.strict = true;
    try {
      host.answers['rules_get'] = { rules: { revision: 4 } };
      host.answers['rules_put'] = { id: 'x1' };
      const engine = new FakeHost();
      engine.autoReply = (f) => {
        const m = f['method'];
        if (m === 'session.list') engine.result(f['id'], { sessions: [{ id: 's1', title: 't', preview: 'p', started_at: 1 }] });
        else if (m === 'session.resume') engine.result(f['id'], { session_id: 's1', message_count: 0, messages: [], info: {} });
        else if (m === 'plugin.boopis.describe') engine.result(f['id'], { capabilities: [], config: {} });
        else if (m === 'plugin.boopis.rules.draft') engine.result(f['id'], { text: 'Allow make deploy', excepts: ['user.1'] });
        else engine.result(f['id'], {});
      };
      const client = new GatewayClient(engine);
      await client.connect();
      const p = createLiveProvider({ client, mock: createMockProvider({ simulate: false }) });
      await p.ready;
      const answer = async (id: string, how: 'approved' | 'always'): Promise<void> => {
        engine.event('approval.request', 's1', { prompt_id: id, command: 'make deploy', description: 'ships it', execution_generation: 2 });
        p.waits.resolve(id, how);
        await new Promise((r) => setTimeout(r, 0));
      };
      p.sessions.conversation('s1');
      await new Promise((r) => setTimeout(r, 0));
      await answer('a1', 'approved');
      expect(said('rules_put')).toEqual([]);
      await answer('a2', 'always');
      expect(said('rules_put')).toEqual([{ rule: expect.objectContaining({ type: 'exception', state: 'draft' }), expectedRevision: 4 }]);
    } finally { vi.unstubAllGlobals(); }
  });
});
