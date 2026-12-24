import { describe, expect, it } from 'vitest';
import type { GatewayClient } from '../gateway';
import { createLiveBots } from './bots';
import { remoteRoster } from './places';
import type { PlacesSource } from '../../data/places';

const local = { profiles: [{ name: 'default', path: '/h', is_default: true }, { name: 'atlas', path: '/h/atlas', description: 'reviews' }] };
const client = { request: (m: string) => Promise.resolve(m === 'profiles.list' ? local : {}), requestRaw: () => Promise.resolve({}), onEvent: () => () => undefined, onState: () => () => undefined, close: () => Promise.resolve() } as unknown as GatewayClient;
const ids = async (remote: () => Promise<never>) => {
  const bots = createLiveBots({ client, now: () => new Date('2026-11-19T10:00:00Z'), pollMs: null, remote });
  await bots.ready; await bots.settled();
  return { ids: bots.source.snapshot().bots.map((b) => [b.id, b.name]), client };
};
const src = (down: boolean) => ({
  list: { get: () => [{ id: 'server-build-box', engine: true, state: 'ok' }, { id: 'server-old', engine: true, state: 'failed' }] },
  serverRoster: (id: string) => (down ? Promise.reject(new Error('down')) : Promise.resolve({ profiles: [{ name: 'default', is_default: true }, { name: 'iris', display_name: ' Iris ' }], bots: [], id }))
}) as unknown as PlacesSource;

describe('a server’s bots in the roster', () => {
  it('are keyed server-<slug>/<profile>, named as the server names them, beside the local ones', async () => {
    const r = await ids(() => remoteRoster(src(false)) as Promise<never>);
    expect(r.ids).toEqual([['atlas', 'atlas'], ['server-build-box/iris', 'Iris']]);
  });
  it('are none when the server is down or refused its key, and the local ones stay', async () => {
    expect((await ids(() => remoteRoster(src(true)) as Promise<never>)).ids).toEqual([['atlas', 'atlas']]);
    expect(await remoteRoster(null)).toEqual([]);
  });
  it('and one server that is down takes none of another\'s away', async () => {
    const two = { list: { get: () => ['down', 'up'].map((id) => ({ id, engine: true, state: 'ok' })) }, serverRoster: (id: string) => (id === 'down' ? Promise.reject(new Error('down')) : Promise.resolve({ profiles: [{ name: 'iris' }], bots: [] })) } as unknown as PlacesSource;
    expect((await remoteRoster(two)).map((b) => b.row.name)).toEqual(['up/iris']);
  });
});
