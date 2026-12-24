import { describe, expect, it } from 'vitest';
import { FakeHermes, NOW, botOf, modelHost, open } from '../../test/bots/testing';
import type { FakeLink } from '../../test/bots/testing';
import { HostError } from '../bridge';
import type { GatewayClient } from '../gateway';
import { createLiveBots } from './bots';

describe('what is said of a bot\'s home, and to whom it is asked', () => {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  it('a bot whose home the host could not finish is still saved, with a note that says so', async () => {
    const h = new FakeHermes();
    const { bridge } = modelHost(h);
    const { bots } = await open(h, { ...bridge, prepare: () => Promise.reject(new HostError('hx.internal', 'the disk is full')) });
    await expect(bots.source.admin!.saveOwn('nina', { cfg: { gov: 'ungoverned' } })).resolves.not.toThrow();
    expect(botOf(bots, 'nina')!.info!.notes.setup).toContain('the disk is full');
  });
  it('a bot still being made is no failed setup', async () => {
    const h = new FakeHermes();
    const { bridge } = modelHost(h);
    const { bots } = await open(h, { ...bridge, prepare: () => Promise.resolve({ changed: false, problems: ['no home yet'], unfinished: true }) });
    await bots.source.admin!.saveOwn('nina', { cfg: { gov: 'ungoverned' } });
    expect(botOf(bots, 'nina')!.info!.notes.setup).toBeUndefined();
  });
  it('the host\'s notice is shown once, however often the roster is read', async () => {
    const h = new FakeHermes(), shown: string[] = [];
    const { bridge } = modelHost(h);
    const bots = createLiveBots({ client: h.main as unknown as GatewayClient, linkTo: h.linkTo, now: () => NOW, pollMs: null, bridge: { ...bridge, notice: () => Promise.resolve('read this') }, notify: (t) => shown.push(t) });
    await bots.ready; await bots.settled();
    h.main.reconnect();
    await wait(50); await bots.settled();
    expect(shown).toEqual(['read this']);
  });
  it('what a removal lists is only what is lost', async () => {
    const lines = async (has: object): Promise<readonly string[]> => {
      const h = new FakeHermes(), call = h.main.requestRaw.bind(h.main);
      h.main.requestRaw = (m, p) => (m === 'plugin.boopis.bots.inspect' ? Promise.resolve({ path: '/x', bytes: 10, files: 1, truncated: false, has_sessions: false, memory_files: 0, skills: 0, boopis_bytes: 0, ...has }) : call(m, p));
      return (await (await open(h)).bots.source.admin!.removal('nina')).lines;
    };
    const bare = await lines({});
    for (const has of [{ has_sessions: true }, { memory_files: 1 }, { skills: 1 }]) {
      const more = await lines(has);
      expect(more).toHaveLength(bare.length + 1);
      expect(more).toEqual(expect.arrayContaining([...bare]));
    }
  });
  it('a schedule the engine could not read is unknown, never an empty one', async () => {
    const h = new FakeHermes();
    const link = h.linkTo;
    h.linkTo = async (profile) => { const l = await link(profile) as unknown as FakeLink; const ask = l.requestRaw.bind(l); l.requestRaw = (m, p) => (m === 'cron.manage' ? Promise.resolve({ error: 'busy' }) : ask(m, p)); return l as unknown as GatewayClient; };
    const { bots } = await open(h);
    const info = botOf(bots, 'nina')!.info!;
    expect(info.notes.jobs).toBeTruthy();
    expect(info.jobs).toBeNull();
  });
  it('a burst of changes reads the roster at most twice', async () => {
    const { h, bots } = await open();
    const was = h.main.calls.filter((c) => c.method === 'profiles.list').length;
    for (let i = 0; i < 6; i++) h.main.reconnect();
    await wait(50); await bots.settled();
    const reads = h.main.calls.filter((c) => c.method === 'profiles.list').length - was;
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(2);
  });
  it('an interview is asked on the bot\'s own link, where its files and tools are', async () => {
    const { h, bots } = await open();
    await bots.source.admin!.interview!('nina', { answers: [] } as never).catch(() => undefined);
    const asked = (l: FakeLink): boolean => l.calls.some((c) => c.method === 'plugin.boopis.bots.interview');
    expect(asked(h.links.get('nina')!)).toBe(true);
    expect(asked(h.main)).toBe(false);
  });
});
