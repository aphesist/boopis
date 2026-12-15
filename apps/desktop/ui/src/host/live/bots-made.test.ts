/* A bot a team's build is making reads as half-made until the host says its action is made (15 December, the real app: a bot built
   without a failure stayed out of the sidebar, held back until a second, slow prepare had answered). */
import { describe, expect, it } from 'vitest';
import type { BotsEvent } from '../../data';
import type { GatewayClient } from '../gateway';
import type { BotsBridge } from '../bots-bridge';
import { createLiveBots } from './bots';

describe('a bot a build is making', () => {
  it('is half-made while the host says so, and a working bot the moment its action is made', async () => {
    const profiles = [{ name: 'default', path: '/h', is_default: true }];
    const client = { request: (m: string) => Promise.resolve(m === 'profiles.list' ? { profiles } : {}), requestRaw: () => Promise.resolve({}), onEvent: () => () => undefined, onState: () => () => undefined, close: () => Promise.resolve() } as unknown as GatewayClient;
    const asked: string[] = [];
    const bridge = { prepare: (name: string) => { asked.push(name); return Promise.resolve({ changed: false, problems: [], unfinished: true }); }, notice: () => Promise.resolve(null) } as unknown as BotsBridge;
    const bots = createLiveBots({ client, now: () => new Date('2026-12-15T20:16:00Z'), pollMs: null, bridge });
    await bots.ready; await bots.settled();
    const events: BotsEvent[] = []; bots.source.subscribe((e) => { events.push(e); });
    const kai = () => bots.source.snapshot().bots.find((b) => b.id === 'kai');
    profiles.push({ name: 'kai', path: '/h/profiles/kai', is_default: false });   // the build's engine profile: the roster sees it mid-build
    await bots.refresh(); await bots.settled();
    expect(asked).toEqual(['kai']);
    expect(kai()?.unfinished, 'the host says the build has not finished it').toBe(true);
    events.length = 0;
    bots.made('kai');
    expect(kai()?.unfinished, 'made: a working bot at once').toBeUndefined();
    expect(events.map((e) => e.type)).toEqual(['bot']);
    await bots.refresh(); await bots.settled();
    expect(asked, 'and no second prepare is asked for or waited on').toEqual(['kai']);
    bots.made('nobody');   // a bot the roster has not seen: nothing to do
    expect(events.map((e) => e.type)).toEqual(['bot']);
  });
});
