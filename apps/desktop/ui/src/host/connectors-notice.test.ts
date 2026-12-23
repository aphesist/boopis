import { describe, expect, it, vi } from 'vitest';
import { listenConnectorRestarts, noticeText, switchConnector } from './connectors-notice';
import type { RestartNotice } from './connectors-notice';

describe('the notice of a restart that waited for idle sessions', () => {
  it('says what the host told it, and a plain sentence when it told nothing', () => {
    expect(noticeText({ names: ['a'], ok: true, message: 'Restarted to read the key. a connected, 2 tools' })).toBe('Restarted to read the key. a connected, 2 tools');
    expect(noticeText({ names: [], ok: true, message: '' })).toBe('boopis restarted to read the key.');
    expect(noticeText({ names: [], ok: false, message: '' })).toBe('boopis did not restart. The key is saved; restart boopis to use it.');
  });
  it('shows each notice as a notice while listening, and stops when told', async () => {
    let send: (n: RestartNotice) => void = () => undefined;
    const stop = vi.fn();
    const notices: string[] = [];
    const off = await listenConnectorRestarts((t) => { notices.push(t); }, (cb) => { send = cb; return Promise.resolve(stop); });
    send({ names: ['x'], ok: false, message: 'Hermes was not restarted (gave up). The key is saved; restart Hermes to use it.' });
    expect(notices).toEqual(['Hermes was not restarted (gave up). The key is saved; restart Hermes to use it.']);
    off();
    expect(stop).toHaveBeenCalled();
  });
});

describe('a session panel\'s switch', () => {
  it('says why a connector stays off, and nothing when it is on', async () => {
    const said: string[] = [], answer = (ok: boolean) => ({ setEnabled: () => Promise.resolve({ ok, tools: [], error: null, prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: 'hx.connectors.stopped', needs: [] }) });
    await switchConnector(answer(true), 'notes', true, (t) => { said.push(t); });
    await switchConnector(answer(false), 'notes', true, (t) => { said.push(t); });
    expect(said).toEqual(['notes is off: Its program stopped before it connected.']);
  });
});
