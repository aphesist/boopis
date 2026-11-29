/* Where bots work, read from the desktop host (ADR-0067): each place in the seam's shape, and each change passed as given. */
import { describe, expect, it, vi } from 'vitest';
import { placeFrom, placesSource } from './places';
import type { PlacesDeps } from './places';

const HERE = { id: 'here', kind: 'here', label: 'This computer', hint: 'Works right away, with nothing to download.', recommended: true, state: 'ready', bots: ['kai'] };
const VPS = { id: 'server-vps', kind: 'server', label: 'vps', hint: 'deploy@vps.example.org', host: 'vps.example.org', port: 2222, user: 'deploy', folder: '~', state: 'untrusted', reason: null, fingerprint: 'SHA256:abc', public_key: 'ssh-ed25519 AAAA boopis', bots: [] };
const deps = (o: Partial<PlacesDeps> = {}): PlacesDeps => ({
  list: vi.fn(() => Promise.resolve([HERE, VPS, { id: 'odd' }])), addServer: vi.fn(() => Promise.resolve(VPS)),
  trust: vi.fn(() => Promise.resolve({ ...VPS, state: 'untested' })), test: vi.fn(() => Promise.resolve({ ...VPS, state: 'failed', reason: 'The server refused the key.' })),
  remove: vi.fn(() => Promise.resolve([HERE])), setBotPlace: vi.fn(() => Promise.resolve([HERE, VPS])), onChanged: vi.fn(() => () => undefined), ...o
});

describe('the places source', () => {
  it('reads each place as the host says it and leaves out what is not one', async () => {
    const src = placesSource(deps());
    await src.refresh();
    expect(src.list.get().map((p) => p.id)).toEqual(['here', 'server-vps']);
    expect(placeFrom(VPS)).toMatchObject({ kind: 'server', host: 'vps.example.org', port: 2222, fingerprint: 'SHA256:abc', publicKey: 'ssh-ed25519 AAAA boopis', reason: null });
    expect(placeFrom(HERE)).toMatchObject({ recommended: true, bots: ['kai'], publicKey: null });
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
});
