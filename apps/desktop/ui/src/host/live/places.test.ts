/* Where bots work, read from the desktop host (ADR-0067): each place in the seam's shape, and each change passed as given. */
import { describe, expect, it, vi } from 'vitest';
import { botPlaceFrom, placeFrom, placesSource } from './places';
import type { PlacesDeps } from './places';

const HERE = { id: 'here', kind: 'here', label: 'Directly on this computer', hint: 'No container: the bot works straight on your files.', state: 'ready', hidden: true, bots: ['kai'] };
const BOX = { id: 'container', kind: 'container', label: 'This computer', hint: 'Uses your own computer\'s power.', recommended: true, default: true, state: 'needs_runtime', installs: 'Docker', bots: [] };
const BOT = { default: 'container', runtime: 'Docker', bot: { place: 'container', uses_default: true, project: null } };
const VPS = { id: 'server-vps', kind: 'server', label: 'vps', hint: 'deploy@vps.example.org', host: 'vps.example.org', port: 2222, user: 'deploy', folder: '~', state: 'untrusted', reason: null, fingerprint: 'SHA256:abc', public_key: 'ssh-ed25519 AAAA boopis', bots: [] };
const ENGINE = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'Always on', host: 'build-box.example.org', state: 'install', engine: true, needs: 'install', bots: [] };
const deps = (o: Partial<PlacesDeps> = {}): PlacesDeps => ({
  list: vi.fn(() => Promise.resolve([HERE, VPS, { id: 'odd' }])), addServer: vi.fn(() => Promise.resolve(VPS)),
  trust: vi.fn(() => Promise.resolve({ ...VPS, state: 'untested' })), test: vi.fn(() => Promise.resolve({ ...VPS, state: 'failed', reason: 'The server refused the key.' })),
  remove: vi.fn(() => Promise.resolve([HERE])), setBotPlace: vi.fn(() => Promise.resolve([HERE, VPS])), setDefault: vi.fn(() => Promise.resolve([BOX])), installRuntime: vi.fn(() => Promise.resolve([{ ...BOX, state: 'installing' }])), checkRuntime: vi.fn(() => Promise.resolve([BOX])),
  botsOn: vi.fn(() => Promise.resolve(['iris', 7, 'kai'])), moveBots: vi.fn(() => Promise.resolve({ moved: ['iris'], left: ['kai'] })),
  botState: vi.fn(() => Promise.resolve(BOT)), useDefault: vi.fn(() => Promise.resolve(BOT)), setProject: vi.fn(() => Promise.resolve({ ...BOT, bot: { ...BOT.bot, project: '/work/app' } })),
  checkServer: vi.fn(() => Promise.resolve({ address: 'build-box.example.org', engine: '0.23.2' })), addEngine: vi.fn(() => Promise.resolve(ENGINE)), installPlugin: vi.fn(() => Promise.reject(new Error('That place cannot take bots now.'))),
  hostKey: vi.fn(() => Promise.resolve({ host: 'vps.example.org', port: 22, fingerprint: 'SHA256:abc' })), newKey: vi.fn(() => Promise.resolve({ public: 'ssh-ed25519 AAAA boopis' })),
  addSsh: vi.fn(() => Promise.resolve(VPS)), setUp: vi.fn(() => Promise.resolve(null)), setupState: vi.fn(() => Promise.resolve({ state: 'running', stage: 'boopis', done: 1, total: 3 })), cancelSetup: vi.fn(() => Promise.resolve(null)),
  rekey: vi.fn(() => Promise.resolve(ENGINE)), serverRoster: vi.fn(() => Promise.resolve({ profiles: [{ name: 'iris' }], bots: 5 })),
  discover: vi.fn(() => Promise.resolve([{ name: 'Mac mini', address: '192.168.1.20', port: 47077 }, { nope: 1 }])), pair: vi.fn(() => Promise.resolve({ ...VPS, id: 'server-mac-mini', label: 'Mac mini', yours: true, state: 'ok' })), pairing: vi.fn(() => Promise.resolve({ step: 'code', code: '418207' })),
  lend: vi.fn(() => Promise.resolve({ on: true, open: true, code: '418207', peer: null, ended: 0, paired: null, port: 47077, ssh: 'done', offers: { wake: true, docker: false } })),
  wake: vi.fn(() => Promise.resolve({ ...VPS, id: 'server-mac-mini', yours: true, power: 'awake', awake: true, can_wake: true })), tailnet: vi.fn(() => Promise.resolve([{ name: 'mac-mini', address: 'mac-mini.t.ts.net' }, { name: 1 }, 'x'])),
  onChanged: vi.fn(() => () => undefined), ...o
});

describe('the places source', () => {
  it('reads each place as the host says it and leaves out what is not one', async () => {
    const src = placesSource(deps());
    await src.refresh();
    expect(src.list.get().map((p) => p.id)).toEqual(['here', 'server-vps']);
    expect(placeFrom(VPS)).toMatchObject({ kind: 'server', host: 'vps.example.org', port: 2222, fingerprint: 'SHA256:abc', publicKey: 'ssh-ed25519 AAAA boopis', reason: null });
    expect(placeFrom(HERE)).toMatchObject({ hidden: true, bots: ['kai'], publicKey: null });
    expect(placeFrom(BOX)).toMatchObject({ recommended: true, isDefault: true, state: 'needs_runtime', installs: 'Docker' });
    expect(placeFrom({ ...BOX, state: 'ready', runtime: 'Podman' })?.runtime).toBe('Podman');
  });
  it('passes the form, the trust and the test as given; a refusal is a sentence', async () => {
    const d = deps(), src = placesSource(d);
    expect((await src.addServer({ name: 'vps', host: 'vps.example.org', user: 'deploy' })).state).toBe('untrusted');
    expect(d.addServer).toHaveBeenCalledWith('vps', 'vps.example.org', null, 'deploy', null, null);
    await src.trust('server-vps', 'SHA256:abc');
    expect(d.trust).toHaveBeenCalledWith('server-vps', 'SHA256:abc');
    expect((await src.test('server-vps')).reason).toBe('The server refused the key.');
    const refusing = placesSource(deps({ remove: () => Promise.reject({ code: 'hx.places.in_use', message: 'Bots work there. Move them first.' }) }));
    await expect(refusing.remove('server-vps', false)).rejects.toThrow('Bots work there. Move them first.');
    await src.setBotPlace('kai', 'server-vps');
    expect(d.setBotPlace).toHaveBeenCalledWith('kai', 'server-vps');
  });
  it('reads the list again when the host says a place changed', async () => {
    let cb: (() => void) | null = null;
    const d = deps({ onChanged: (f) => { cb = f; return () => undefined; } });
    placesSource(d);
    (cb as unknown as () => void)();
    await new Promise((r) => setTimeout(r, 0));
    expect(d.list).toHaveBeenCalledTimes(2);
  });
  it('sets the default, installs and looks again, and each answer is the list', async () => {
    const d = deps(), src = placesSource(d);
    await new Promise((r) => setTimeout(r, 0));
    await src.installRuntime();
    expect(d.installRuntime).toHaveBeenCalled();
    expect(src.list.get().map((p) => p.state)).toEqual(['installing']);
    await src.checkRuntime(); await src.setDefault('container');
    expect(d.setDefault).toHaveBeenCalledWith('container');
    const refusing = placesSource(deps({ setDefault: () => Promise.reject({ code: 'hx.places.refused', message: 'boopis needs containers on this computer first.' }) }));
    await expect(refusing.setDefault('container')).rejects.toThrow('needs containers');
  });
  it('asks which bots work on a place and moves them without touching the list it has', async () => {
    const d = deps(), src = placesSource(d);
    await new Promise((r) => setTimeout(r, 0));
    const before = src.list.get();
    expect(await src.botsOn('here')).toEqual(['iris', 'kai']);
    await src.moveBots('here', 'container');
    expect(d.moveBots).toHaveBeenCalledWith('here', 'container');
    await new Promise((r) => setTimeout(r, 0));
    expect(src.list.get().map((p) => p.id)).toEqual(before.map((p) => p.id));
    const failing = placesSource(deps({ moveBots: () => Promise.reject({ message: 'The server could not be reached.' }) }));
    await expect(failing.moveBots('here', 'box')).rejects.toThrow('could not be reached');
  });
  it('reads where a bot works and what it keeps', async () => {
    const d = deps(), src = placesSource(d);
    expect(await src.botState('kai')).toEqual({ default: 'container', runtime: 'Docker', place: 'container', usesDefault: true, project: null });
    expect((await src.setProject('kai', '/work/app')).project).toBe('/work/app');
    expect(d.setProject).toHaveBeenCalledWith('kai', '/work/app');
    await src.useDefault('kai');
    expect(d.useDefault).toHaveBeenCalledWith('kai');
    expect(botPlaceFrom({ default: 'x' })).toBeNull();
    await expect(placesSource(deps({ botState: () => Promise.resolve({}) })).botState('kai')).rejects.toThrow('did not say');
  });
  it('adds a server that runs the engine: the key is passed once and the place says what its plugin needs', async () => {
    const d = deps(), src = placesSource(d);
    expect(await src.checkServer('build-box.example.org')).toEqual({ address: 'build-box.example.org', engine: '0.23.2' });
    const p = await src.addEngine('build-box', 'build-box.example.org', 'k3y');
    expect(d.addEngine).toHaveBeenCalledWith('build-box', 'build-box.example.org', 'k3y');
    expect(p).toMatchObject({ engine: true, needs: 'install', hint: 'Always on' });
    expect(JSON.stringify(p)).not.toContain('k3y');
    await expect(src.installPlugin(p.id)).rejects.toThrow('That place cannot take bots now.');
  });
  it('gives a refused server a new key and reads the roster there', async () => {
    const d = deps(), src = placesSource(d);
    expect((await src.rekey('server-build-box', 'n3w')).id).toBe('server-build-box');
    expect(d.rekey).toHaveBeenCalledWith('server-build-box', 'n3w');
    expect(await src.serverRoster('server-build-box')).toEqual({ profiles: [{ name: 'iris' }], bots: [] });
    expect(await src.serverBots('server-build-box')).toEqual(['iris']);
  });

  it('names a server\'s bots but the default and the archived, and none when the roster cannot be read', async () => {
    const roster = { profiles: [{ name: 'default', is_default: true }, { name: 'iris', display_name: 'Iris' }, { name: 'moss' }, { name: 'old' }], bots: [{ name: 'old', archived: true }] };
    expect(await placesSource(deps({ serverRoster: () => Promise.resolve(roster) })).serverBots('server-build-box')).toEqual(['Iris', 'moss']);
    expect(await placesSource(deps({ serverRoster: () => Promise.reject(new Error('down')) })).serverBots('server-build-box')).toEqual([]);
  });

  it('reads a bare server\'s key, key and setup, and sends the made key as the pending one', async () => {
    const d = deps(), src = placesSource(d);
    expect(await src.hostKey('vps.example.org')).toEqual({ host: 'vps.example.org', port: 22, fingerprint: 'SHA256:abc' });
    expect(await src.newKey()).toBe('ssh-ed25519 AAAA boopis');
    await src.addSsh({ name: 'vps', host: 'vps.example.org', port: 22, user: 'deploy', keyPath: null, fingerprint: 'SHA256:abc' });
    expect(d.addSsh).toHaveBeenCalledWith('vps', 'vps.example.org', 22, 'deploy', null, 'SHA256:abc', true);
    await src.addSsh({ name: 'vps', host: 'h', port: null, user: 'deploy', keyPath: '/k', fingerprint: 'SHA256:abc' });
    expect(d.addSsh).toHaveBeenLastCalledWith('vps', 'h', null, 'deploy', '/k', 'SHA256:abc', false);
    expect(await src.setupState('server-vps')).toEqual({ state: 'running', stage: 'boopis', done: 1, total: 3 });
    await src.setUp('server-vps', 'pw');
    expect(d.setUp).toHaveBeenCalledWith('server-vps', 'pw');
  });
  it('does not trust a state it was not told of', async () => {
    const src = placesSource(deps({ setupState: () => Promise.resolve({ state: 'melting', stage: 'x', done: 'many' }) }));
    expect(await src.setupState('s')).toEqual({ state: 'idle', stage: 'x', done: 0, total: 3 });
    await expect(placesSource(deps({ hostKey: () => Promise.resolve({}) })).hostKey('h')).rejects.toThrow('did not say');
  });

  it('finds lent computers, pairs, shows the code and reads the lend screen, saying only what the host said', async () => {
    const d = deps(), src = placesSource(d);
    expect(await src.discover()).toEqual([{ name: 'Mac mini', address: '192.168.1.20' }]);
    const p = await src.pair('192.168.1.20', 'Mac mini');
    expect([p.id, p.yours]).toEqual(['server-mac-mini', true]);
    expect(d.pair).toHaveBeenCalledWith('192.168.1.20', 'Mac mini');
    expect(await src.pairing('state')).toEqual({ step: 'code', code: '418207' });
    expect(await src.lend('open')).toMatchObject({ on: true, open: true, code: '418207', peer: null, paired: null, port: 47077 });
    expect(d.lend).toHaveBeenCalledWith('open', null, null);
    expect((await src.lend('state')).offers).toEqual({ wake: true, docker: false });
    await src.lend('open', undefined, true);
    expect(d.lend).toHaveBeenCalledWith('open', null, true);
    expect(await src.tailnet()).toEqual([{ name: 'mac-mini', address: 'mac-mini.t.ts.net' }]);
    expect(await src.wake('server-mac-mini')).toMatchObject({ id: 'server-mac-mini', yours: true, power: 'awake', awake: true, canWake: true });
    const quiet = placesSource(deps({ lend: vi.fn(() => Promise.resolve('odd')), pair: vi.fn(() => Promise.reject({ message: 'That code did not work.' })) }));
    expect(await quiet.lend('state')).toEqual({ on: false, open: false, code: null, peer: null, ended: 0, paired: null, port: null, ssh: '', offers: { wake: false, docker: false } });
    await expect(quiet.pair(null, null)).rejects.toThrow('That code did not work.');
  });
});
