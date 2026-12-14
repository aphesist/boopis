// @vitest-environment jsdom
/* Add a server you rent: the design's words per step, the key never put back, and the flow over the places source. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, PlacesSource } from '../../data/places';
import { openAddServer, serverBody, serverDialog } from './computer-setup';

const PLACE: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'Always on', state: 'install', reason: null, bots: [], fingerprint: null, publicKey: null, engine: true, needs: 'install' };
const text = (html: string): string => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
const tick = async (): Promise<void> => { await new Promise((r) => setTimeout(r, 0)); };
beforeEach(() => { document.body.replaceChildren(); });

describe('the steps of adding a server', () => {
  it('say what the design says, with the name typed', () => {
    expect(text(serverBody('address'))).toContain('A server you rent. Bots there keep working when this computer is off.');
    expect(text(serverBody('address'))).toContain('A bot there keeps its conversations, memory and keys on that server.');
    expect(text(serverBody('unreachable'))).toContain('The server did not answer. Check the address.');
    expect(text(serverBody('engine'))).toContain('The engine already runs there. Paste its access key.');
    expect(text(serverBody('key-wrong'))).toContain('The server refused that access key.');
    expect(text(serverDialog('install', { name: 'build-box' }))).toContain('Install boopis on build-box?');
    expect(text(serverDialog('install', { name: 'build-box' }))).toContain('boopis will put itself on build-box.');
    expect(text(serverDialog('update', { name: 'build-box' }))).toContain('Update boopis on build-box?');
  });
  it('never draw a key back, even one given in the values', () => {
    const html = serverDialog('key-wrong', { name: 'build-box', address: 'b.example.org', ...({ key: 'k3y-secret' } as object) });
    expect(html).not.toContain('k3y-secret');
  });
});

describe('the add dialog', () => {
  const src = (o: Partial<PlacesSource>): PlacesSource => o as unknown as PlacesSource;
  const press = (label: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
  const type = (id: string, v: string): void => { const i = document.querySelector<HTMLInputElement>('[data-add="' + id + '"]'); if (i) i.value = v; };
  it('checks the address, takes the key once and closes, with no install step while that is not built', async () => {
    const calls: string[] = [];
    openAddServer(src({
      checkServer: vi.fn((a: string) => { calls.push('check ' + a); return Promise.resolve({ address: a, engine: '0.23.2' }); }),
      addEngine: vi.fn((n: string, a: string, k: string) => { calls.push('add ' + n + ' ' + a + ' ' + k); return Promise.resolve(PLACE); }),
      installPlugin: vi.fn(() => Promise.reject(new Error('That place cannot take bots now.')))
    }));
    type('address', 'build-box.example.org'); press('Check'); await tick();
    expect(document.body.textContent).toContain('Paste its access key.');
    type('name', 'build-box'); type('key', 'k3y'); press('Add'); await tick();
    expect(calls).toEqual(['check build-box.example.org', 'add build-box build-box.example.org k3y']);
    expect(document.body.textContent).not.toContain('Install boopis on');
    expect(document.body.innerHTML).not.toContain('k3y');
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
  it('says the address did not answer, and a refused key, in the design\'s words', async () => {
    openAddServer(src({ checkServer: () => Promise.reject(new Error('x')), addEngine: () => Promise.reject(new Error('The server refused that access key.')) }));
    type('address', 'nowhere.example.org'); press('Check'); await tick();
    expect(document.body.textContent).toContain('The server did not answer. Check the address.');
    document.body.replaceChildren();
    openAddServer(src({ checkServer: (a: string) => Promise.resolve({ address: a, engine: '1' }), addEngine: () => Promise.reject(new Error('The server refused that access key.')) }));
    type('address', 'b.example.org'); press('Check'); await tick();
    type('name', 'build-box'); type('key', 'zq9x'); press('Add'); await tick();
    expect(document.body.textContent).toContain('The server refused that access key.');
    expect(document.body.innerHTML).not.toContain('zq9x');
  });
  it('gives a server whose key was refused a new one, in the key-wrong step, and closes', async () => {
    const calls: string[] = [];
    openAddServer(src({ rekey: (id: string, k: string) => { calls.push(id + ' ' + k); return Promise.resolve(PLACE); } }), { place: PLACE, step: 'key-wrong' });
    expect(document.body.textContent).toContain('The server refused that access key.');
    type('key', 'fresh-key'); press('Try again'); await tick();
    expect(calls).toEqual(['server-build-box fresh-key']);
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
});

describe('a bare server', () => {
  const BARE: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'deploy@h', state: 'untested', reason: null, bots: [], fingerprint: 'SHA256:p4Vt', publicKey: 'ssh-ed25519 AAAA boopis' };
  const src = (o: Partial<PlacesSource>): PlacesSource => o as unknown as PlacesSource;
  const press = (label: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
  const type = (id: string, v: string): void => { const i = document.querySelector<HTMLInputElement>('[data-add="' + id + '"]'); if (i) i.value = v; };
  const noEngine = { checkServer: () => Promise.reject(new Error('no engine')), hostKey: vi.fn(() => Promise.resolve({ host: 'b.example.org', port: 22, fingerprint: 'SHA256:p4Vt9wq2' })), newKey: () => Promise.resolve('ssh-ed25519 AAAA boopis') };
  it('say what the design says in each step', () => {
    expect(text(serverBody('trust', { fingerprint: 'SHA256:p4Vt', address: 'b' }))).toContain('The server answered with this key. If your host shows the same one, trust it.');
    expect(serverBody('trust', { fingerprint: 'SHA256:p4Vt' })).toContain('The server&#39;s key');
    expect(text(serverBody('empty', { pub: 'ssh-ed25519 AAAA' }))).toContain('Nothing runs there yet. boopis sets it up once, over SSH.');
    expect(text(serverBody('empty', { pub: 'ssh-ed25519 AAAA' }))).toContain('Put this key on the server for that user, then test.');
    expect(text(serverBody('refused', { pub: 'k', user: 'deploy', error: 'The server refused the key. Put it on the server for deploy, then test again.' }))).toContain('The server refused the key. Put it on the server for deploy, then test again.');
    expect(text(serverBody('admin', { name: 'build-box' }))).toContain('The key works. To set up build-box, boopis needs the server\'s admin password once.');
    expect(text(serverBody('admin', { name: 'build-box' }))).toContain('boopis uses it once and doesn\'t keep it.');
    expect(text(serverBody('setting-up', { name: 'build-box', setup: { state: 'running', stage: 'boopis', done: 1, total: 3 } }))).toContain('Setting up build-box. This takes a few minutes.');
    expect(text(serverBody('added', { name: 'build-box' }))).toContain('build-box is ready. Its bots run there, each in its own computer.');
    expect(text(serverBody('added', { name: 'build-box', bots: ['Iris', 'Moss'] }))).toMatch(/Iris\s*Moss/);
    expect(serverBody('added', { name: 'build-box', bots: [] })).toBe(serverBody('added', { name: 'build-box' }));
    expect(serverDialog('admin', { name: 'x' })).toContain('Back');
    expect(serverDialog('empty', {})).toContain('Test it first');
  });
  it('shows the key to confirm, then adds with that key, tests, and asks for the admin password only after the test passed', async () => {
    const calls: string[] = [];
    openAddServer(src({
      ...noEngine,
      addSsh: vi.fn((f: { name: string; fingerprint: string; keyPath: string | null }) => { calls.push('add ' + f.name + ' ' + f.fingerprint + ' ' + String(f.keyPath)); return Promise.resolve(BARE); }),
      test: vi.fn(() => { calls.push('test'); return Promise.resolve({ ...BARE, state: 'ok' }); })
    }));
    type('address', 'b.example.org'); press('Check'); await tick();
    expect(document.body.textContent).toContain('SHA256:p4Vt9wq2');
    press('Trust and continue'); await tick();
    expect(document.body.textContent).toContain('ssh-ed25519 AAAA boopis');
    type('name', 'build-box'); type('user', 'deploy'); press('Test'); await tick(); await tick();
    expect(calls).toEqual(['add build-box SHA256:p4Vt9wq2 null', 'test']);
    expect(document.body.textContent).toContain('boopis needs the server\'s admin password once.');
  });
  it('says a refused key in the design\'s words and tests again without adding twice', async () => {
    const add = vi.fn(() => Promise.resolve(BARE));
    let ok = false;
    openAddServer(src({ ...noEngine, addSsh: add, test: () => Promise.resolve({ ...BARE, state: ok ? 'ok' : 'failed', reason: ok ? null : 'The server refused the key.' }) }));
    type('address', 'b.example.org'); press('Check'); await tick(); press('Trust and continue'); await tick();
    type('name', 'build-box'); type('user', 'deploy'); press('Test'); await tick(); await tick();
    expect(document.body.textContent).toContain('The server refused the key. Put it on the server for deploy, then test again.');
    ok = true; press('Test again'); await tick(); await tick();
    expect(add).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('admin password');
  });
  it('uses the admin password once, for Set it up alone, never puts it back, and ends on the ready line', async () => {
    const asked: string[] = [];
    const states = [{ state: 'running', stage: 'engine', done: 0, total: 3 }, { state: 'done', stage: null, done: 3, total: 3 }];
    vi.useFakeTimers();
    try {
      openAddServer(src({ ...noEngine, addSsh: () => Promise.resolve(BARE), test: () => Promise.resolve({ ...BARE, state: 'ok' }),
        serverBots: vi.fn(() => Promise.resolve(['Iris'])),
        setUp: vi.fn((id: string, pw: string) => { asked.push(id + ' ' + pw); return Promise.resolve(); }), setupState: () => Promise.resolve((states.length > 1 ? states.shift() : states[0]) as never) }));
      type('address', 'b.example.org'); press('Check'); await vi.advanceTimersByTimeAsync(0); press('Trust and continue'); await vi.advanceTimersByTimeAsync(0);
      type('name', 'build-box'); type('user', 'deploy'); press('Test'); await vi.advanceTimersByTimeAsync(0);
      expect(asked).toEqual([]);
      press('Back'); await vi.advanceTimersByTimeAsync(0);
      expect(document.body.textContent).toContain('Nothing runs there yet');
      press('Test'); await vi.advanceTimersByTimeAsync(0);
      type('admin', 'p4ss-w0rd'); press('Set it up'); await vi.advanceTimersByTimeAsync(0);
      expect(asked).toEqual(['server-build-box p4ss-w0rd']);
      expect(document.body.innerHTML).not.toContain('p4ss-w0rd');
      expect(document.body.textContent).toContain('Setting up build-box.');
      await vi.advanceTimersByTimeAsync(3500);
      expect(document.body.textContent).toContain('build-box is ready.');
      expect(document.body.textContent).toContain('Iris');
      press('Done');
      expect(document.querySelector('.hx-add-server')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('says the address did not answer when neither an engine nor a key does', async () => {
    openAddServer(src({ checkServer: () => Promise.reject(new Error('x')), hostKey: () => Promise.reject(new Error('y')) }));
    type('address', 'nowhere.example.org'); press('Check'); await tick(); await tick();
    expect(document.body.textContent).toContain('The server did not answer. Check the address.');
  });
});
