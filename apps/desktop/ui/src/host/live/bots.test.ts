import { describe, expect, it } from 'vitest';
import type { BotsEvent } from '../../data';
import type { GatewayClient } from '../gateway';
import { NeedsConfirmation } from '../../data/confirm';
import { lookFor } from '@boopis/ui';
import { createLiveBots } from './bots';
import { madeOutside, ownConfig } from './map-bots';
import { NOW, HOME, FakeLink, FakeHermes, open, botOf, modelHost } from '../../test/bots/testing';
import type { Json } from '../../test/bots/testing';

describe('a reply that was stopped', () => {
  const NOTE = 'The reply was stopped.', WORDS = 'Operation interrupted: waiting for model response (6.6s elapsed).';
  const stopped = async (said: string): Promise<unknown[]> => {
    const { h, bots } = await open();
    bots.source.send('atlas', 'deploy', 'bots'); await tickAll();
    const link = h.links.get('atlas')!;
    if (said) link.emit({ type: 'message.delta', session_id: 'gw-atlas', payload: { text: said } });
    link.emit({ type: 'message.complete', session_id: 'gw-atlas', payload: { text: WORDS, status: 'interrupted' } });
    return (bots.source.snapshot().threads['atlas'] ?? []).slice(-2).flatMap((m) => (m.kind === 'text' || m.kind === 'note' ? [m.text] : [m.kind]));
  };
  it('says so, and never in the engine\u2019s words', async () => { expect((await stopped('')).at(-1)).toBe(NOTE); expect(JSON.stringify(await stopped(''))).not.toContain('interrupted'); });
  it('keeps what the bot had said, and says it was stopped', async () => { expect(await stopped('Looking at')).toEqual(['Looking at', NOTE]); });
});

describe('the roster is the user’s Hermes profiles, minus the default one', () => {
  it('lists each teammate with Hermes’s name and role, and never the default profile', async () => {
    const { bots } = await open();
    expect(bots.source.snapshot().bots.map((b) => [b.id, b.name, b.role])).toEqual([['atlas', 'atlas', 'reviews pull requests'], ['nina', 'Nina', 'deploys']]);
    expect(bots.source.snapshot().threads).toEqual({ atlas: [], nina: [] });
  });
  it('draws a stored look as stored and any other as the one its name gives, the same every time', async () => {
    const { bots } = await open();
    expect(botOf(bots, 'atlas')).toMatchObject({ shape: 'triangle', color: '#f23b5a' });
    expect(botOf(bots, 'atlas')).not.toHaveProperty('eyes');
    const nina = botOf(bots, 'nina')!;
    expect({ shape: nina.shape, color: nina.color }).toEqual(lookFor('Nina'));
  });
  it('reports only what Hermes reports: model, skills, toolsets, routines, sessions, whether it runs', async () => {
    const { bots } = await open();
    const info = botOf(bots, 'atlas')!.info!;
    expect(info.model).toBe('main/fake-a');
    expect(info.skills).toEqual([{ name: 'git', label: 'git', enabled: true }, { name: 'web', label: 'web', enabled: false }]);
    expect(info.toolsets?.[0]).toMatchObject({ name: 'terminal', enabled: true });
    expect(info.jobs).toEqual([{ id: 'j1', name: 'morning', schedule: '0 9 * * 1-5', prompt: 'Review what changed', enabled: true, next: 'in 2 h', last: null, deliver: 'room:g-paper-past-@atlas' }]);
    expect(info.sessions?.map((s) => s.title)).toEqual(['review billing', 'first words']);
    expect(info.running).toBe(true);
    expect(botOf(bots, 'nina')!.info!.running).toBe(false);
    expect(botOf(bots, 'atlas')!.state).toBe('working');
    expect(botOf(bots, 'nina')!.info!.model).toBeNull();
    expect(botOf(bots, 'atlas')!.cfg).toMatchObject({ instructions: 'You review.\n', model: 'main/fake-a', cron: '0 9 * * 1-5', gov: 'ungoverned' });
  });
  it('an archived profile is not a teammate, and its name is free', async () => {
    const h = new FakeHermes();
    h.profiles.push({ name: 'archived--hex', path: HOME + '/profiles/archived--hex', description: 'x' });
    h.archived['archived--hex'] = { name: 'hex', at: 't' };
    const { bots } = await open(h);
    expect(bots.source.snapshot().bots.map((b) => b.id)).toEqual(['atlas', 'nina']);
    expect(bots.source.archived.get()).toEqual([{ id: 'archived--hex', name: 'archived--hex', was: 'hex', at: 't', when: '' }]);
    expect(bots.source.admin!.planCreate('hex').profile).toBe('hex');
  });
  it('says why when Hermes cannot be read, and shows no bots instead of sample ones', async () => {
    const h = new FakeHermes(); h.failProfilesList = true;
    const { bots } = await open(h);
    expect(bots.source.snapshot().bots).toEqual([]);
    expect(bots.source.admin!.note()).toMatch(/gateway down/);
  });
  it('a teammate whose own link fails shows its schedule and sessions as unknown, with the reason', async () => {
    const h = new FakeHermes(); h.failLink = true;
    const { bots } = await open(h);
    const info = botOf(bots, 'atlas')!.info!;
    expect(info.jobs).toBeNull();
    expect(info.notes['jobs']).toMatch(/does not serve atlas/);
    expect(info.sessions?.[0]?.title).toBe('review billing');
    expect(bots.schedules.list.get()).toEqual([]);
  });
  it('reads the roster again on a sessions or cron change and announces what changed', async () => {
    const { h, bots, events } = await open();
    events.length = 0;
    h.profiles.push({ name: 'kai', path: HOME + '/profiles/kai', description: 'docs' });
    h.describes['kai'] = { name: 'kai', soul: '', model: { provider: '', default: '' } };
    (h.main as FakeLink).emit({ type: 'sessions.changed' });
    await new Promise((r) => setTimeout(r, 500)); await bots.settled();
    expect(events.filter((e) => e.type === 'bot-created').map((e) => (e as { bot: { id: string } }).bot.id)).toEqual(['kai']);
    h.profiles = h.profiles.filter((p) => p['name'] !== 'nina');
    await bots.source.admin!.open('atlas');
    (h.main as FakeLink).emit({ type: 'cron.changed' });
    await new Promise((r) => setTimeout(r, 500)); await bots.settled();
    expect(events.some((e) => e.type === 'bot-archived' && e.id === 'nina')).toBe(true);
  });
});

describe('a teammate’s toolsets and project folder go through the plugin', () => {
  it('switches toolsets and reads the engine’s list back; sets the folder, and a folder that is not there is refused', async () => {
    const { h, bots } = await open();
    await bots.source.admin!.setToolsets('atlas', ['web'], ['browser']);
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.toolsets')!.params).toEqual({ name: 'atlas', on: ['web'], off: ['browser'] });
    await bots.source.admin!.setProject('atlas', '/home/me/repos/paper');
    expect(bots.source.snapshot().bots.find((b) => b.id === 'atlas')!.info!.project).toBe('/home/me/repos/paper');
    await expect(bots.source.admin!.setProject('atlas', '/nowhere')).rejects.toThrow(/not a folder/);
  });
});

describe('the schedules are the teammates’ routines', () => {
  it('lists each job with its words, next run and state, and pauses and resumes through cron.manage on its own link', async () => {
    const { h, bots } = await open();
    expect(bots.schedules.list.get()).toEqual([{ id: 'atlas/j1', bot: 'atlas', what: 'morning', when: 'weekdays at 09:00', next: 'in 2 h', paused: false }]);
    bots.schedules.setPaused('atlas/j1', true);
    await bots.settled(); await new Promise((r) => setTimeout(r, 0)); await bots.settled();
    expect(h.links.get('atlas')!.calls.some((c) => c.method === 'cron.manage' && c.params['action'] === 'pause' && c.params['name'] === 'j1')).toBe(true);
    expect(bots.schedules.list.get()[0]).toMatchObject({ paused: true, next: '' });
  });
  it('cannot run a routine on demand and says so', async () => {
    const { bots } = await open();
    expect(bots.unavailable['schedules.runNow']).toMatch(/on demand/);
    expect(bots.unavailable['bots.send']).toBeUndefined();
  });
});

describe('making a bot is Hermes’s profiles.create, then the look in boopis’s own store', () => {
  it('plans the folder, the model and a name that Hermes will accept', async () => {
    const { bots } = await open();
    const a = bots.source.admin!;
    expect(a.models()).toEqual(['main/fake-a', 'main/fake-b', 'nous/hermes-4']);
    expect(a.planCreate('Kai')).toEqual({ profile: 'kai', folder: HOME + '/profiles/kai', model: 'main/fake-a', notes: [] });
    expect(a.planCreate('atlas').profile).toBe('atlas-2');
    expect(a.planCreate('default').profile).toBe('default-2');
    expect(a.planCreate('archived--x').profile).toBe('x');
    expect(a.planCreate('nova!').notes).toEqual([]);
  });
  it('keeps the name as typed in boopis\'s record and shows it, never the slug (QA, the live roster showed night-shift)', async () => {
    const { h, bots } = await open();
    const made = await bots.source.admin!.create({ name: 'Night shift', role: 'works overnight', shape: 'circle', color: '#3b82f6', instructions: '' }, { model: null });
    expect(made.id).toBe('night-shift');
    expect(made.name).toBe('Night shift');
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.write')!.params).toMatchObject({ name: 'night-shift', display: 'Night shift' });
  });
  it('creates the profile with no alias and the role, saves the look, gives it its model through the host, and opens it', async () => {
    const h = new FakeHermes();
    const host = modelHost(h);
    const { bots, events } = await open(h, host.bridge);
    events.length = 0;
    const made = await bots.source.admin!.create({ name: 'kai', role: 'docs and changelog', shape: 'drop', color: '#4fc9a8', instructions: 'You write docs.' }, { model: 'nous/hermes-4' });
    const call = h.main.calls.find((c) => c.method === 'profiles.create')!;
    expect(call.params).toEqual({ name: 'kai', description: 'docs and changelog', no_alias: true, soul: 'You write docs.\n' });
    expect(host.calls).toEqual(['prepare kai fresh', 'setModel kai nous/hermes-4']);
    expect(h.own['kai']).toMatchObject({ look: { shape: 'drop', color: '#4fc9a8' }, settings: { gov: 'ungoverned' } });
    expect(made).toMatchObject({ id: 'kai', shape: 'drop' });
    expect(made.info?.model).toBe('nous/hermes-4');
    expect(events.map((e) => e.type)).toContain('bot-created');
  });
  it('a provider whose key was saved after the list was read is read again, and the bot is made on it', async () => {
    const h = new FakeHermes();
    const host = modelHost(h);
    const { bots } = await open(h, host.bridge);
    h.extraProviders = [{ slug: 'openrouter', name: 'OpenRouter', models: ['claude-opus-5-5'], authenticated: true }];
    const made = await bots.source.admin!.create({ name: 'kai', role: '', shape: 'drop', color: '#4fc9a8', instructions: '' }, { model: 'openrouter/claude-opus-5-5' });
    expect(made.info?.model).toBe('openrouter/claude-opus-5-5');
    expect(h.main.calls.filter((c) => c.method === 'model.options').length).toBeGreaterThanOrEqual(2);
  });
  it('a model that no configured provider has is refused before anything is made', async () => {
    const { h, bots } = await open();
    await expect(bots.source.admin!.create({ name: 'kai', role: '', shape: 'circle', color: '#fff000', instructions: '' }, { model: 'ghost/none' })).rejects.toThrow(/not a model of a configured provider/);
    expect(h.main.calls.some((c) => c.method === 'profiles.create')).toBe(false);
    await expect(bots.source.admin!.create({ name: 'kai', role: '', shape: 'circle', color: '#fff000', instructions: '' }, { model: 'nous/hermes-4' })).rejects.toThrow(/desktop app/);
    expect(h.main.calls.some((c) => c.method === 'profiles.create')).toBe(false);
  });
  it('a bot whose model the host refused is made on the main model, and its glance says why', async () => {
    const h = new FakeHermes();
    const host = modelHost(h, (name) => ({ code: 'hx.bots.model_unreachable', message: 'nous is not a provider ' + name + ' can reach. ' + name + ' can reach main' }));
    const { bots } = await open(h, host.bridge);
    const made = await bots.source.admin!.create({ name: 'kai', role: '', shape: 'drop', color: '#4fc9a8', instructions: '' }, { model: 'nous/hermes-4' });
    expect(made.id).toBe('kai');
    expect(made.info?.model).not.toBe('nous/hermes-4');
    expect(botOf(bots, 'kai')!.info!.notes.setup).toBe('boopis could not finish setting it up: it runs on the main profile’s model, not nous/hermes-4: nous is not a provider kai can reach. kai can reach main');
  });
});

describe('the settings sheet edits the real profile, and shows the diff first', () => {
  it('plans each write by the file Hermes keeps it in', async () => {
    const { bots } = await open();
    const w = bots.source.admin!.review('atlas', { role: 'security reviewer', instructions: 'You review.\nBe terse.\n', model: 'main/fake-b', addRoutines: [{ name: 'weekly', prompt: 'p', schedule: '0 9 * * 1' }], removeRoutines: ['j1'] });
    expect(w).toEqual([
      { file: 'profiles/atlas/profile.yaml: role', diff: '- reviews pull requests\n+ security reviewer' },
      { file: 'profiles/atlas/SOUL.md', diff: '  You review.\n+ Be terse.' },
      { file: 'profiles/atlas/config.yaml: model', diff: '- main/fake-a\n+ main/fake-b' },
      { file: 'profiles/atlas/cron: routines', diff: '- weekdays at 09:00: morning\n+ mondays at 09:00: weekly' }
    ]);
    expect(bots.source.admin!.review('atlas', { role: 'reviews pull requests', instructions: 'You review.\n' })).toEqual([]);
  });
  it('saves through profiles.configure, the host’s model command and cron.manage, then reads the profile again', async () => {
    const h = new FakeHermes();
    const host = modelHost(h);
    const { bots } = await open(h, host.bridge);
    await bots.source.admin!.save('atlas', { role: 'security reviewer', instructions: 'New soul\n', model: 'main/fake-b', addRoutines: [{ name: 'weekly', prompt: 'look', schedule: '0 9 * * 1' }], removeRoutines: ['j1'] });
    expect(h.main.calls.find((c) => c.method === 'profiles.configure')!.params).toEqual({ name: 'atlas', description: 'security reviewer', soul: 'New soul\n' });
    expect(host.calls).toEqual(['setModel atlas main/fake-b']);
    expect(h.links.get('atlas')!.calls.filter((c) => c.method === 'cron.manage').map((c) => c.params['action'])).toEqual(expect.arrayContaining(['remove', 'add']));
    const b = botOf(bots, 'atlas')!;
    expect([b.role, b.cfg.instructions, b.cfg.model, b.info!.jobs?.map((j) => j.name)]).toEqual(['security reviewer', 'New soul\n', 'main/fake-b', ['weekly']]);
  });
  it('asks for confirmation when the engine does, and sends the confirmed pick once', async () => {
    const h = new FakeHermes();
    const host = modelHost(h, (_n, _p, _m, confirm) => (confirm ? null : { code: 'hx.bots.confirm_model', message: 'This model is expensive.' }));
    const { bots } = await open(h, host.bridge);
    const asked = bots.source.admin!.save('atlas', { model: 'nous/hermes-4' });
    await expect(asked).rejects.toBeInstanceOf(NeedsConfirmation);
    await expect(asked).rejects.toThrow('This model is expensive.');
    expect(botOf(bots, 'atlas')!.info!.model).toBe('main/fake-a');
    await bots.source.admin!.save('atlas', { model: 'nous/hermes-4' }, { confirmModel: true });
    expect(botOf(bots, 'atlas')!.info!.model).toBe('nous/hermes-4');
    expect(host.calls).toEqual(['setModel atlas nous/hermes-4', 'setModel atlas nous/hermes-4 confirmed']);
  });
  it('a pick the bot cannot reach leaves its model and shows the host’s sentence, with what it can reach', async () => {
    const h = new FakeHermes();
    const host = modelHost(h, (name) => ({ code: 'hx.bots.model_unreachable', message: 'nous is not a provider ' + name + ' can reach. ' + name + ' can reach main' }));
    const { bots } = await open(h, host.bridge);
    await expect(bots.source.admin!.save('atlas', { model: 'nous/hermes-4' })).rejects.toThrow('the model (nous is not a provider atlas can reach. atlas can reach main) could not be saved, and the rest was.');
    expect(botOf(bots, 'atlas')!.info!.model).toBe('main/fake-a');
    expect(h.main.calls.some((c) => c.method === 'profiles.configure')).toBe(false);
  });
  it('says so when the host read the model back and it was not the pick', async () => {
    const h = new FakeHermes();
    const host = modelHost(h, (name) => ({ code: 'hx.bots.not_saved', message: name + '’s model was not changed: it is still main/fake-a, not main/fake-b' }));
    const { bots } = await open(h, host.bridge);
    await expect(bots.source.admin!.save('atlas', { role: 'reviewer', model: 'main/fake-b' })).rejects.toThrow(/the model \(atlas’s model was not changed: it is still main\/fake-a, not main\/fake-b\) could not be saved, and the rest was\./);
    expect(botOf(bots, 'atlas')!.info!.model).toBe('main/fake-a');
    expect(botOf(bots, 'atlas')!.role).toBe('reviewer');
  });
  it('writes no model without the host, which is what checks it', async () => {
    const { h, bots } = await open();
    await expect(bots.source.admin!.save('atlas', { role: 'x', model: 'main/fake-b' })).rejects.toThrow('A bot’s model can be set in the desktop app.');
    expect(h.main.calls.some((c) => c.method === 'profiles.configure')).toBe(false);
  });
  it('says what Hermes refused and keeps what it accepted', async () => {
    const { h, bots } = await open();
    h.describes['atlas']!['soul'] = 'x';
    const orig = h.main.requestRaw.bind(h.main);
    h.main.requestRaw = async (m: string, p: Json) => (m === 'profiles.configure' ? { ok: false, applied: { soul: false, description: true } } : orig(m, p));
    await expect(bots.source.admin!.save('atlas', { role: 'r', instructions: 'y' })).rejects.toThrow(/SOUL\.md could not be saved/);
  });
  it('saves boopis’s own settings in the plugin’s store, never through a Hermes config method', async () => {
    const { h, bots } = await open();
    await bots.source.admin!.saveOwn('atlas', { cfg: { gov: 'ungoverned', cap: '1.00', approvals: { push: 'block' } }, look: { shape: 'star' } });
    expect(h.main.calls.at(-1)).toMatchObject({ method: 'plugin.boopis.bots.write', params: { name: 'atlas', look: { shape: 'star' }, settings: { gov: 'ungoverned', cap: '1.00' }, approvals: { push: 'block' } } });
    expect(h.main.calls.some((c) => c.method === 'profiles.configure')).toBe(false);
    expect(botOf(bots, 'atlas')).toMatchObject({ shape: 'star', cfg: { gov: 'ungoverned', cap: '1.00' } });
  });
  it('passes the owner’s one-time grants when it changes a bot’s tiers or cap (B47 H5)', async () => {
    const h = new FakeHermes();
    const { bridge } = modelHost(h);
    const asked: string[] = [];
    bridge.ownerGrant = (purpose) => { asked.push(purpose); return Promise.resolve('g-' + purpose); };
    const { bots } = await open(h, bridge);
    await bots.source.admin!.saveOwn('atlas', { cfg: { gov: 'ungoverned', cap: '1.00', approvals: { push: 'block' } } });
    expect(asked).toEqual(['bots.write.approvals', 'bots.write.cap']);
    expect(h.main.calls.filter((c) => c.method === 'plugin.boopis.bots.write').at(-1)!.params).toMatchObject({ owner_grants: { 'bots.write.approvals': 'g-bots.write.approvals', 'bots.write.cap': 'g-bots.write.cap' } });
    asked.length = 0;
    await bots.source.admin!.saveOwn('atlas', { look: { shape: 'star' } });
    expect(asked).toEqual([]);
  });
  it('turns Governed on only on a frontier model, and says why it will not otherwise', async () => {
    const { h, bots } = await open();
    await expect(bots.source.admin!.saveOwn('atlas', { cfg: { gov: 'governed' } })).rejects.toThrow('Governed mode needs a frontier model, and atlas runs on fake-a.');
    expect(h.main.calls.some((c) => c.method === 'plugin.boopis.bots.write')).toBe(false);
    h.describes['atlas']!['model'] = { provider: 'claude-subscription-directsdk-experimental', default: 'opus' };
    await bots.source.admin!.open('atlas');
    const fresh = await open(h);
    await fresh.bots.source.admin!.open('atlas');
    await fresh.bots.source.admin!.saveOwn('atlas', { cfg: { gov: 'governed' } });
    expect(h.own['atlas']).toMatchObject({ settings: { gov: 'governed' } });
    await expect(fresh.bots.source.admin!.save('atlas', { model: 'main/fake-b' })).rejects.toThrow(/Governed mode needs a frontier model/);
    expect(h.main.calls.some((c) => c.method === 'profiles.configure')).toBe(false);
  });
  it('a look changed in the editor is written with bots.write, shape and colour only, and a profile made outside gets its store', async () => {
    const { h, bots, events } = await open();
    expect(botOf(bots, 'nina')).toMatchObject({ ...lookFor('Nina'), madeOutside: true });
    events.length = 0;
    bots.source.update('nina', { look: { shape: 'cloud', color: '#9b5cf6' } });
    await bots.settled(); await new Promise((r) => setTimeout(r, 0));
    expect(h.main.calls.at(-1)).toEqual({ method: 'plugin.boopis.bots.write', params: { name: 'nina', look: { shape: 'cloud', color: '#9b5cf6' } } });
    expect(h.own['nina']).toEqual({ look: { shape: 'cloud', color: '#9b5cf6' } });
    const ev = events.find((e) => e.type === 'bot') as { bot: { id: string; shape: string; color: string; madeOutside?: true } };
    expect(ev.bot).toMatchObject({ id: 'nina', shape: 'cloud', color: '#9b5cf6' });
    expect('madeOutside' in ev.bot).toBe(false);
  });
});

describe('archive keeps everything, delete asks first and says what goes', () => {
  it('archives by pausing the routines, closing the link and asking the plugin; undo brings it all back', async () => {
    const { h, bots, events } = await open();
    const link = h.links.get('atlas')!;
    events.length = 0;
    const done = await bots.source.admin!.archive('atlas');
    expect(link.calls.some((c) => c.params['action'] === 'pause' && c.params['name'] === 'j1')).toBe(true);
    expect(link.closed).toBe(true);
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.archive')!.params).toEqual({ name: 'atlas', paused_jobs: ['j1'] });
    expect(events).toContainEqual({ type: 'bot-archived', id: 'atlas' });
    expect(bots.source.snapshot().bots.map((b) => b.id)).toEqual(['nina']);
    expect(bots.source.admin!.planCreate('atlas').profile).toBe('atlas');
    await done.undo();
    expect(bots.source.snapshot().bots.map((b) => b.id)).toContain('atlas');
    expect(h.jobs['atlas']![0]!['enabled']).toBe(true);
  });
  it('a failed archive resumes the routines it paused', async () => {
    const { h, bots } = await open();
    const orig = h.main.requestRaw.bind(h.main);
    h.main.requestRaw = async (m: string, p: Json) => { if (m === 'plugin.boopis.bots.archive') throw new Error('hx.bots.engine_failed'); return orig(m, p); };
    await expect(bots.source.admin!.archive('atlas')).rejects.toThrow(/engine_failed/);
    expect(h.jobs['atlas']![0]!['enabled']).toBe(true);
    expect(bots.source.snapshot().bots.map((b) => b.id)).toContain('atlas');
  });
  it('says what deleting removes, counted by the plugin on the disk', async () => {
    const { bots } = await open();
    const note = await bots.source.admin!.removal('atlas');
    expect(note.folder).toBe(HOME + '/profiles/atlas');
    expect(note.lines).toEqual([
      'Its folder, 3.0 MB in 240 files', 'All its sessions', 'Its memory', 'Its 9 skills', 'Its 1 routine', 'Its look and settings'
    ]);
  });
  it('deletes only with the name, through the plugin, and the bot goes', async () => {
    const { h, bots } = await open();
    await expect(bots.source.admin!.remove('atlas', 'yes')).rejects.toThrow();
    expect(bots.source.snapshot().bots.map((b) => b.id)).toContain('atlas');
    await bots.source.admin!.remove('atlas', 'atlas');
    expect(h.links.get('atlas')!.closed).toBe(true);
    expect(bots.source.snapshot().bots.map((b) => b.id)).toEqual(['nina']);
  });
});

describe('which profiles boopis did not make (the "made outside boopis" mark)', () => {
  it('keeps the mark through an archive and a restore: those write only the `archived` note, never a look or a setting', () => {
    const p = (record: Record<string, unknown> | null) => ({ name: 'nina', path: '/p', record, problem: null, archived: null }) as Parameters<typeof madeOutside>[0];
    expect(madeOutside(p({ schema_version: 1, archived: { name: 'nina', at: '2026-11-19T12:00:00' } }))).toBe(true);
    expect(madeOutside(p({ schema_version: 1 }))).toBe(true);
    expect(madeOutside(p({ schema_version: 1, look: { color: '#4fc9a8' } }))).toBe(false);
    expect(madeOutside(p({ schema_version: 1, settings: { cap: '1.00' } }))).toBe(false);
    expect(madeOutside(p({ schema_version: 1, approvals: { deploy: true } }))).toBe(false);
  });
  it('a profile with no store of boopis’s own is marked, and one with a store is not', async () => {
    const { bots } = await open();
    expect(botOf(bots, 'nina')!.madeOutside).toBe(true);
    expect(botOf(bots, 'atlas')!.madeOutside).toBeUndefined();
  });
  it('is marked only on what the plugin said: a plugin that did not answer, or a store it could not read, marks nothing', async () => {
    const none = new FakeHermes(); none.failOwn = true;
    expect(botOf((await open(none)).bots, 'nina')!.madeOutside).toBeUndefined();
    const broken = new FakeHermes(); broken.problems['nina'] = 'bot.json could not be read: bad json';
    expect(botOf((await open(broken)).bots, 'nina')!.madeOutside).toBeUndefined();
  });
  it('saving any boopis setting creates the store, and the next event says the mark is gone', async () => {
    const { bots, events } = await open();
    events.length = 0;
    await bots.source.admin!.saveOwn('nina', { cfg: { cap: '1.00' } });
    const bot = events.find((e) => e.type === 'bot') as { bot: { id: string; madeOutside?: true } };
    expect(bot.bot.id).toBe('nina');
    expect('madeOutside' in bot.bot).toBe(false);
    expect(botOf(bots, 'nina')!.madeOutside).toBeUndefined();
  });
  it('a look saved for it does the same', async () => {
    const { bots } = await open();
    await bots.source.admin!.saveOwn('nina', { look: { shape: 'star' } });
    expect(botOf(bots, 'nina')!.madeOutside).toBeUndefined();
  });
  it('writing a Hermes setting (the role) creates no store of boopis’s, so the mark stays', async () => {
    const { bots } = await open();
    await bots.source.admin!.save('nina', { role: 'ships things' });
    expect(botOf(bots, 'nina')!.madeOutside).toBe(true);
  });
});

describe('what a bot may do is what the plugin enforces (ADR-0050)', () => {
  it('shows the plugin’s own tiers, and only what the record names when the plugin did not say', () => {
    const tiers = { deploys: 'ask', network: 'allow', spend: 'block', delete: 'nonsense' };
    expect(ownConfig({ approvals: { network: true } }, tiers).approvals).toEqual({ deploys: 'ask', network: 'allow', spend: 'block', delete: 'ask' });
    expect(ownConfig({ approvals: { network: true, people: false } }).approvals).toEqual({ network: 'ask', people: 'allow' });
    expect(ownConfig(null).approvals).toEqual({});
  });
  it('a bot with no cap in its record has none: the plugin enforces no other', () => {
    expect(ownConfig({ settings: {} }).cap).toBe('');
    expect(ownConfig({ settings: { cap: '1.20' } }).cap).toBe('1.20');
  });
  it('a new bot is made with no cap and no tiers written: no limit unless the owner sets one, and the plugin’s default tiers', async () => {
    const h = new FakeHermes();
    const { bots } = await open(h, modelHost(h).bridge);
    await bots.source.admin!.create({ name: 'kai', role: 'docs', shape: 'drop', color: '#4fc9a8', instructions: 'You write docs.' }, { model: 'nous/hermes-4' });
    const writes = h.main.calls.filter((c) => c.method === 'plugin.boopis.bots.write');
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(w.params).not.toHaveProperty('approvals');
    expect(h.own['kai']).toMatchObject({ settings: { gov: 'ungoverned', workspace: 'worktree' } });
    for (const w of writes) expect((w.params as { settings?: Record<string, unknown> }).settings ?? {}).not.toHaveProperty('cap');
  });
});
describe('archived bots, restored from the Archived group and the palette', () => {
  const archive = (h: FakeHermes, name: string, was: string, at: string): void => {
    h.profiles.push({ name, path: HOME + '/profiles/' + name, description: 'x' });
    h.archived[name] = { name: was, at, paused_jobs: [] };
  };
  it('lists them newest first, by the name they return to, with when as the lists say it', async () => {
    const h = new FakeHermes();
    archive(h, 'archived--old', 'old', '2026-11-12T10:00:00+00:00');
    archive(h, 'archived--hex', 'hex', '2026-11-18T09:30:00+00:00');
    archive(h, 'archived--now', 'now', '2026-11-19T09:58:00+00:00');
    archive(h, 'archived--lost', 'lost', '');
    const { bots } = await open(h);
    expect(bots.source.archived.get().map((a) => [a.was, a.when])).toEqual([['now', '2m'], ['hex', 'yesterday'], ['old', '12/11'], ['lost', '']]);
  });
  it('restores one under its old name: the plugin renames it, the roster reads again, the routines it paused run again', async () => {
    const h = new FakeHermes();
    archive(h, 'archived--hex', 'hex', '2026-11-18T09:30:00+00:00');
    h.archived['archived--hex']!['paused_jobs'] = ['j9'];
    h.jobs['archived--hex'] = [{ job_id: 'j9', name: 'scan', schedule: '0 9 * * 1', prompt_preview: 'scan', enabled: false }];
    h.describes['hex'] = { name: 'hex', soul: '', model: { provider: '', default: '' } };
    const { bots, events } = await open(h);
    events.length = 0;
    await bots.source.restore('archived--hex');
    await bots.settled();
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.restore')!.params).toEqual({ name: 'archived--hex' });
    expect(events.some((e) => e.type === 'bot-created' && e.bot.id === 'hex')).toBe(true);
    expect(bots.source.archived.get()).toEqual([]);
    expect(h.jobs['hex']![0]!['enabled']).toBe(true);
  });
  it('refuses a name that is in use again before anything moves, with the plugin’s own words, and the archived bot stays', async () => {
    const h = new FakeHermes();
    archive(h, 'archived--nina', 'nina', '2026-11-16T17:05:00+00:00');
    const { bots } = await open(h);
    await expect(bots.source.restore('archived--nina')).rejects.toThrow('there is a teammate called nina already; archive or delete it, then restore');
    expect(h.main.calls.some((c) => c.method === 'plugin.boopis.bots.restore')).toBe(false);
    expect(bots.source.archived.get().map((a) => a.was)).toEqual(['nina']);
  });
  it('deletes one from Settings › Bots: its folder counted, then the plugin deletes the profile by the name it has now', async () => {
    const h = new FakeHermes();
    archive(h, 'archived--hex', 'hex', '2026-11-18T09:30:00+00:00');
    const { bots } = await open(h);
    const admin = bots.source.admin!;
    const note = await admin.removal('archived--hex');
    expect(note.lines).toContain('Its routines');
    await admin.remove('archived--hex', 'archived--hex');
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.delete')!.params).toEqual({ name: 'archived--hex', confirm: 'archived--hex' });
    expect(bots.source.archived.get()).toEqual([]);
  });
  it('discarding an untouched new bot takes its row and orb away at once, while its profile is still being deleted (QA W2-07)', async () => {
    const h = new FakeHermes();
    let finish: () => void = () => undefined;
    h.deleteGate = new Promise<void>((ok) => { finish = ok; });
    const { bots } = await open(h);
    const events: BotsEvent[] = [];
    bots.source.subscribe((e) => { events.push(e); });
    const done = bots.source.discard!('nina');
    await Promise.resolve();
    expect(events.filter((e) => e.type === 'bot-archived')).toEqual([{ type: 'bot-archived', id: 'nina' }]);
    expect(bots.source.snapshot().bots.map((b) => b.id), 'gone before the delete ended').toEqual(['atlas']);
    expect(h.profiles.some((p) => p['name'] === 'nina'), 'its profile is still there').toBe(true);
    h.main.reconnect();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(h.main.calls.filter((c) => c.method === 'profiles.list').length, 'the roster was read meanwhile').toBeGreaterThan(1);
    expect(events.some((e) => e.type === 'bot-created'), 'not shown again as a ghost').toBe(false);
    expect(bots.source.snapshot().bots.map((b) => b.id)).toEqual(['atlas']);
    finish();
    await done;
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.delete')!.params).toEqual({ name: 'nina', confirm: 'nina' });
    expect(bots.source.snapshot().bots.map((b) => b.id)).toEqual(['atlas']);
    expect(events.filter((e) => e.type === 'bot-archived')).toHaveLength(1);
  });
  it('a new bot left untouched while it is still being made never stands in the list: the roster sees its profile, and the discard hides it and deletes it once it exists (QA W2-07)', async () => {
    const h = new FakeHermes();
    let finish: () => void = () => undefined;
    h.createGate = new Promise<void>((ok) => { finish = ok; });
    const { bots, events } = await open(h);
    const admin = bots.source.admin!;
    const planned = admin.planCreate('Orion').profile;
    const made = admin.create({ name: 'Orion', role: '', shape: 'circle', color: '#3b82f6', instructions: '' }, { model: null });
    made.catch(() => undefined);
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    h.main.reconnect();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(bots.source.snapshot().bots.map((b) => b.id), 'the roster showed it before it was made').toContain(planned);
    const done = bots.source.discard!(planned);
    await Promise.resolve();
    expect(events.filter((e) => e.type === 'bot-archived').map((e) => (e as { id: string }).id), 'gone at once').toEqual([planned]);
    expect(bots.source.snapshot().bots.map((b) => b.id)).not.toContain(planned);
    expect(h.main.calls.some((c) => c.method === 'plugin.boopis.bots.delete'), 'not deleted while it is being made').toBe(false);
    const created = events.filter((e) => e.type === 'bot-created').length;
    finish();
    await expect(made).rejects.toThrow(/discarded/);
    await done;
    expect(h.main.calls.find((c) => c.method === 'plugin.boopis.bots.delete')!.params).toEqual({ name: planned, confirm: planned });
    expect(events.filter((e) => e.type === 'bot-created').length, 'it is not shown again').toBe(created);
    expect(bots.source.snapshot().bots.map((b) => b.id)).not.toContain(planned);
    expect(events.filter((e) => e.type === 'bot-archived')).toHaveLength(1);
  });
  it('a discard whose delete fails puts the bot back with the next read, and says why', async () => {
    const h = new FakeHermes();
    h.deleteGate = Promise.reject(new Error('the folder is busy'));
    h.deleteGate.catch(() => undefined);
    const { bots } = await open(h);
    await expect(bots.source.discard!('nina')).rejects.toThrow('the folder is busy');
    expect(bots.source.snapshot().bots.map((b) => b.id).sort()).toEqual(['atlas', 'nina']);
  });
  it('a restore the plugin refuses reaches the user as the plugin said it', async () => {
    const h = new FakeHermes();
    archive(h, 'archived--hex', 'hex', '2026-11-18T09:30:00+00:00');
    const { bots } = await open(h);
    const orig = h.main.requestRaw.bind(h.main);
    h.main.requestRaw = async (m: string, p: Json) => { if (m === 'plugin.boopis.bots.restore') throw new Error('there is a teammate called hex already; archive or delete it, then restore'); return orig(m, p); };
    await expect(bots.source.restore('archived--hex')).rejects.toThrow(/already/);
  });
});

const tickAll = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const kinds = (events: BotsEvent[]): string[] => events.map((e) => e.type);

describe('a conversation with a teammate is a session of its own profile', () => {
  it('makes the session on the bot’s own link and submits the message there, never on the user’s', async () => {
    const { h, bots } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    const calls = h.links.get('atlas')!.calls.map((c) => c.method);
    expect(calls).toContain('session.create');
    expect(h.links.get('atlas')!.calls.find((c) => c.method === 'prompt.submit')!.params).toMatchObject({ session_id: 'gw-atlas', text: 'hello' });
    expect(h.main.calls.map((c) => c.method)).not.toContain('session.create');
    expect(bots.source.sessions!.current('atlas')).toBe('st-atlas');
  });
  it('streams the reply as one message attributed to the bot, and the user’s own message comes first', async () => {
    const { bots, events } = await open();
    events.length = 0;
    bots.source.send('atlas', 'hello', 'dock');
    await tickAll();
    const msgs = events.filter((e): e is Extract<BotsEvent, { type: 'message' }> => e.type === 'message');
    expect(msgs.map((m) => [m.message.kind, m.message.who, m.streaming])).toEqual([['text', 'you', false], ['tool', 'atlas', false], ['text', 'atlas', true]]);
    const end = events.find((e) => e.type === 'message-end') as Extract<BotsEvent, { type: 'message-end' }>;
    expect(end.text).toBe('On it.');
    expect(kinds(events).filter((k) => k === 'run')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'run').pop()).toMatchObject({ running: false });
    expect(bots.source.snapshot().threads['atlas']!.map((m) => m.kind === 'text' ? m.text : m.kind)).toEqual(['hello', 'tool', 'On it.']);
  });
  it('draws each tool call as its row, a written file as its card, a refused call with why, and keeps the engine\'s order (QA B1, D3, D6)', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    events.length = 0;
    const link = h.links.get('atlas')!;
    const ev = (type: string, payload: Record<string, unknown>): void => { link.emit({ type, session_id: 'gw-atlas', payload }); };
    ev('message.start', {});
    ev('message.delta', { text: 'Writing the notes.' });
    ev('tool.start', { tool_id: 'w1', name: 'write_file', context: 'docs/NOTES.md' });
    ev('tool.complete', { tool_id: 'w1', name: 'write_file', args: { path: 'docs/NOTES.md', content: 'a\nb\nc' } });
    ev('tool.start', { tool_id: 't1', name: 'terminal', context: 'make' });
    ev('tool.complete', { tool_id: 't1', name: 'terminal', is_error: true, summary: 'exit 2' });
    ev('plugin.boopis.tool.refused', { name: 'terminal', target: 'git push --force', reason: 'protected_path', message: 'x' });
    ev('approval.request', { prompt_id: 'p1', command: 'git push origin notes', description: 'push' });
    ev('message.delta', { text: 'Pushed.' });
    ev('message.complete', { text: 'Writing the notes.\n\nPushed.' });
    const thread = bots.source.snapshot().threads['atlas']!.slice(3);
    expect(thread.map((m) => m.kind === 'text' ? 'text:' + m.text : m.kind === 'tool' ? 'tool:' + m.tool + ':' + (m.state ?? '') + ':' + (m.why ?? '') : m.kind === 'file' ? 'file:' + m.name + ':' + m.meta : m.kind)).toEqual([
      'text:Writing the notes.', 'file:NOTES.md:3 lines', 'tool:Terminal:failed:exit 2', 'tool:Terminal:refused:That path is protected.', 'approval', 'text:Pushed.'
    ]);
    expect(events.filter((e) => e.type === 'message-replaced')).toHaveLength(2);
    expect(events.filter((e): e is Extract<BotsEvent, { type: 'message' }> => e.type === 'message' && e.message.kind === 'text').every((e) => e.message.kind !== 'text' || e.message.text !== '' || e.streaming)).toBe(true);
  });
  it('a message said through the local API shows in the open chat as the owner’s own, and its reply streams there as any reply does', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    events.length = 0;
    const link = h.links.get('atlas')!;
    link.emit({ type: 'connection.said', session_id: 'gw-atlas', payload: { text: 'how is the build?', stored_session_id: 'st-atlas' } });
    link.emit({ type: 'message.start', session_id: 'gw-atlas', payload: {} });
    link.emit({ type: 'message.delta', session_id: 'gw-atlas', payload: { text: 'Green' } });
    link.emit({ type: 'message.delta', session_id: 'gw-atlas', payload: { text: ', all of it.' } });
    link.emit({ type: 'message.complete', session_id: 'gw-atlas', payload: { text: 'Green, all of it.' } });
    const msgs = events.filter((e): e is Extract<BotsEvent, { type: 'message' }> => e.type === 'message');
    expect(msgs.map((m) => [m.message.who, m.streaming])).toEqual([['you', false], ['atlas', true]]);
    const mine = msgs[0]!.message;
    expect(mine.kind === 'text' && mine.text).toBe('how is the build?');
    expect(JSON.stringify(mine)).not.toMatch(/island|api|endpoint|client/i);
    expect(events.filter((e) => e.type === 'message-text').length).toBe(2);
    expect(events.find((e) => e.type === 'message-end')).toMatchObject({ text: 'Green, all of it.' });
    expect(bots.source.snapshot().threads['atlas']!.filter((m) => m.kind === 'text').map((m) => m.kind === 'text' ? [m.who, m.text] : [])).toEqual([['you', 'hello'], ['atlas', 'On it.'], ['you', 'how is the build?'], ['atlas', 'Green, all of it.']]);
    expect(events.find((e) => e.type === 'run')).toMatchObject({ running: true });
    expect(events.filter((e) => e.type === 'run').pop()).toMatchObject({ running: false });
  });
  it('the run’s spend against its cap is the plugin’s own count, and unknown stays unknown', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    events.length = 0;
    const link = h.links.get('atlas')!;
    link.emit({ type: 'plugin.boopis.budget.updated', session_id: 'gw-atlas', payload: { spent_usd: 0.2411, limit_usd: 0.6, cap_usd: 0.6, basis: 'api_equivalent' } });
    link.emit({ type: 'plugin.boopis.budget.updated', session_id: 'gw-atlas', payload: { spent_usd: null, unpriced: ['x/y'], limit_usd: 0.6 } });
    link.emit({ type: 'plugin.boopis.budget.updated', session_id: 'gw-other', payload: { spent_usd: 9, limit_usd: 1 } });
    expect(events.filter((e) => e.type === 'spend')).toEqual([
      { type: 'spend', botId: 'atlas', spent: '$0.24', cap: '$0.60' },
      { type: 'spend', botId: 'atlas', spent: null, cap: '$0.60' }
    ]);
  });
  it('a said message for a conversation that is not open draws nothing (it shows when the conversation is opened)', async () => {
    const { h, bots, events } = await open();
    events.length = 0;
    h.links.get('atlas')!.emit({ type: 'connection.said', session_id: 'gw-other', payload: { text: 'unseen', stored_session_id: 'st-other' } });
    expect(events.filter((e) => e.type === 'message')).toEqual([]);
    expect(bots.source.snapshot().threads['atlas']).toEqual([]);
  });
  it('the same conversation opened again by the engine under a new id still shows the said message, and the reply after it', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    events.length = 0;
    const link = h.links.get('atlas')!;
    link.emit({ type: 'connection.said', session_id: 'gw-new', payload: { text: 'again', stored_session_id: 'st-atlas' } });
    link.emit({ type: 'message.start', session_id: 'gw-new', payload: {} });
    link.emit({ type: 'message.complete', session_id: 'gw-new', payload: { text: 'Back.' } });
    expect(bots.source.snapshot().threads['atlas']!.map((m) => m.kind === 'text' ? m.text : '').slice(-2)).toEqual(['again', 'Back.']);
  });
  it('a said message the engine did not take is a note in the thread, in the words the host gave, and the run stops', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    events.length = 0;
    const link = h.links.get('atlas')!;
    link.emit({ type: 'connection.said', session_id: 'gw-atlas', payload: { text: 'lost', stored_session_id: 'st-atlas' } });
    link.emit({ type: 'connection.said_failed', session_id: 'gw-atlas', payload: { reason: 'boopis could not deliver the message: its engine did not answer. Try again in a moment.', stored_session_id: 'st-atlas' } });
    const thread = bots.source.snapshot().threads['atlas']!;
    expect(thread.at(-1)).toMatchObject({ kind: 'note', text: 'boopis could not deliver the message: its engine did not answer. Try again in a moment.' });
    expect(events.filter((e) => e.type === 'run').pop()).toMatchObject({ running: false });
  });
  it('says a failed turn in boopis’s words, never the engine’s', async () => {
    const { bots, events } = await open();
    events.length = 0;
    bots.source.send('atlas', 'fail', 'bots');
    await tickAll();
    const thread = bots.source.snapshot().threads['atlas']!;
    expect(thread.map((m) => m.kind)).toEqual(['text', 'note']);
    const note = thread[1]!;
    expect(note.kind === 'note' && note.text).toBe('atlas can’t reach its model.');
    expect(JSON.stringify(thread)).not.toMatch(/hermes|Unknown provider/i);
    expect(events.some((e) => e.type === 'thread')).toBe(true);
    expect(events.filter((e) => e.type === 'run').pop()).toMatchObject({ running: false });
  });
  it('shows the bot working while it runs a tool, the tool in words, and idle again after', async () => {
    const { bots, events } = await open();
    events.length = 0;
    bots.source.send('nina', 'hello', 'bots');
    await tickAll();
    const states = events.filter((e): e is Extract<BotsEvent, { type: 'bot' }> => e.type === 'bot').map((e) => [e.bot.state, e.bot.activity]);
    expect(states).toContainEqual(['working', 'using git']);
    expect(botOf(bots, 'nina')!.state).toBe('idle');
  });
  it('says a connected server’s tool once, as the room does (the engine names it mcp__fetch__fetch)', async () => {
    const { bots, events } = await open();
    events.length = 0;
    bots.source.send('nina', 'fetch', 'bots');
    await tickAll();
    const said = events.filter((e): e is Extract<BotsEvent, { type: 'bot' }> => e.type === 'bot').map((e) => e.bot.activity).filter(Boolean);
    expect(said).toEqual(['using fetch']);
  });
  it('a message that is not accepted says so in the thread and stops the run', async () => {
    const h = new FakeHermes(); h.failLink = true;
    const { bots, events } = await open(h);
    events.length = 0;
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    const note = bots.source.snapshot().threads['atlas']!.find((m) => m.kind === 'note');
    expect(note).toMatchObject({ kind: 'note' });
    expect((note as { text: string }).text).toMatch(/not sent/);
    expect(events.filter((e) => e.type === 'run').pop()).toMatchObject({ running: false });
  });
  it('an approval is a card in the thread, answered with approval.respond on the bot’s link', async () => {
    const { h, bots, events } = await open();
    bots.source.send('atlas', 'deploy', 'bots');
    await tickAll();
    expect(botOf(bots, 'atlas')!.attention).toBe('approval');
    bots.source.decide('atlas', 'ap-a1', 'approved');
    await tickAll();
    expect(h.links.get('atlas')!.calls.find((c) => c.method === 'approval.respond')!.params).toMatchObject({ session_id: 'gw-atlas', prompt_id: 'a1', choice: 'once', execution_generation: 3 });
    expect(events.find((e) => e.type === 'message-resolved')).toMatchObject({ resolved: 'approved' });
    expect(botOf(bots, 'atlas')!.attention).toBeNull();
  });
  it('a rule\'s card names the real command, and the engine\'s own card for the same call takes the person\'s answer, not a second ask (QA D4, D5)', async () => {
    const { h, bots } = await open();
    bots.source.send('atlas', 'hello', 'bots');
    await tickAll();
    const link = h.links.get('atlas')!;
    const ev = (type: string, payload: Record<string, unknown>): void => { link.emit({ type, session_id: 'gw-atlas', payload }); };
    ev('message.start', {});
    ev('approval.request', { prompt_id: 'r1', execution_generation: 7, command: '<terminal> (plugin approval rule)', description: 'atlas asks: Run a command · git push\ngit push origin notes-0.2\nRule: “Pushes to a shared branch”\n(plugin approval rule)' });
    const card = bots.source.snapshot().threads['atlas']!.find((m) => m.kind === 'approval');
    expect(card?.kind === 'approval' && card.data.title).toBe('git push origin notes-0.2');
    expect(card?.kind === 'approval' && card.data.rule).toBe('Pushes to a shared branch');
    bots.source.decide('atlas', 'ap-r1', 'approved');
    await tickAll();
    ev('approval.request', { prompt_id: 'e1', execution_generation: 7, command: 'git push origin notes-0.2', description: 'Command flagged as dangerous' });
    await tickAll();
    expect(bots.source.snapshot().threads['atlas']!.filter((m) => m.kind === 'approval')).toHaveLength(1);
    expect(link.calls.filter((c) => c.method === 'approval.respond').map((c) => [c.params['prompt_id'], c.params['choice']])).toEqual([['r1', 'once'], ['e1', 'once']]);
    ev('approval.request', { prompt_id: 'e2', execution_generation: 7, command: 'git push origin notes-0.2', description: 'Command flagged as dangerous' });
    expect(bots.source.snapshot().threads['atlas']!.filter((m) => m.kind === 'approval')).toHaveLength(2);
  });
  it('a thread card takes the dock’s standing answers: turn is session, always is once and keeps a draft', async () => {
    for (const [answer, choice] of [['turn', 'session'], ['always', 'once'], ['denied', 'deny']] as const) {
      const h = new FakeHermes();
      const drafts: unknown[][] = [];
      const rules = {
        plugin: async (method: string, params: Record<string, unknown>) => { drafts.push([method, params]); return { text: 'Allow make deploy for atlas', excepts: ['user.1'] }; },
        host: { get: async () => ({ rules: { revision: 4 } }), put: async (rule: unknown, rev: number) => { drafts.push(['put', rule, rev]); return { id: 'x1' }; } }
      };
      const bots = createLiveBots({ client: h.main as unknown as GatewayClient, linkTo: h.linkTo, now: () => NOW, pollMs: null, bridge: null, rules });
      const events: BotsEvent[] = [];
      bots.source.subscribe((e) => events.push(e));
      await bots.ready; await bots.settled();
      bots.source.send('atlas', 'deploy', 'bots');
      await tickAll();
      bots.source.decide('atlas', 'ap-a1', answer);
      await tickAll();
      expect(h.links.get('atlas')!.calls.find((c) => c.method === 'approval.respond')!.params).toMatchObject({ choice });
      expect(events.find((e) => e.type === 'message-resolved')).toMatchObject({ resolved: answer === 'denied' ? 'denied' : 'approved' });
      if (answer === 'always') {
        expect(drafts[0]).toEqual(['rules.draft', { session_id: 'gw-atlas', description: 'ships it' }]);
        expect(drafts[1]).toMatchObject(['put', { state: 'draft', type: 'exception' }, 4]);
      } else {
        expect(drafts).toEqual([]);
      }
    }
  });
  it('stops the reply with session.interrupt, and only while one is running', async () => {
    const { h, bots } = await open();
    expect(bots.source.stop('atlas')).toBe(false);
    bots.source.send('atlas', 'deploy', 'bots');
    await tickAll();
    expect(bots.source.stop('atlas')).toBe(true);
    await tickAll();
    expect(h.links.get('atlas')!.calls.map((c) => c.method)).toContain('session.interrupt');
  });
  it('opening a recent session resumes it: its words are the thread and the next message continues it', async () => {
    const { h, bots, events } = await open();
    await bots.source.sessions!.open('atlas', 's1');
    const thread = bots.source.snapshot().threads['atlas']!;
    expect(thread.map((m) => (m.kind === 'text' ? [m.who, m.text] : m.kind))).toEqual([['you', 'review billing'], ['atlas', 'Looks fine.']]);
    expect(events.find((e) => e.type === 'thread')).toMatchObject({ botId: 'atlas' });
    expect(bots.source.sessions!.current('atlas')).toBe('s1');
    bots.source.send('atlas', 'and now?', 'bots');
    await tickAll();
    const calls = h.links.get('atlas')!.calls;
    expect(calls.map((c) => c.method)).not.toContain('session.create');
    expect(calls.find((c) => c.method === 'prompt.submit')!.params['session_id']).toBe('gw2-atlas');
  });
  it('starting over empties the thread and the next message makes a new session', async () => {
    const { h, bots } = await open();
    await bots.source.sessions!.open('atlas', 's1');
    bots.source.sessions!.fresh('atlas');
    expect(bots.source.snapshot().threads['atlas']).toEqual([]);
    expect(bots.source.sessions!.current('atlas')).toBeNull();
    bots.source.send('atlas', 'new', 'bots');
    await tickAll();
    expect(h.links.get('atlas')!.calls.map((c) => c.method)).toContain('session.create');
  });
  it('refuses to open a session while the bot is replying', async () => {
    const { bots } = await open();
    bots.source.send('atlas', 'deploy', 'bots');
    await tickAll();
    await expect(bots.source.sessions!.open('atlas', 's1')).rejects.toThrow(/finish its reply/);
  });
  it('is messageable where a link exists, and says why where it does not', async () => {
    expect((await open()).bots.unavailable['bots.send']).toBeUndefined();
    const bare = createLiveBots({ client: new FakeHermes().main as unknown as GatewayClient, now: () => NOW, pollMs: null });
    expect(bare.unavailable['bots.send']).toMatch(/cannot talk to a teammate/);
  });
});

describe('what a teammate cannot do yet is not pretended', () => {
  it('the catalog lists only this app as a channel, and reserves default', async () => {
    const { bots } = await open();
    expect(bots.source.catalog().channels).toEqual([{ id: 'app', name: 'This app', hint: 'always on' }]);
    expect(bots.source.catalog().reserved).toEqual(['default']);
  });
});


describe('what a bot’s home needs is the host’s (ADR-0042)', () => {
  function bridged(h = new FakeHermes()) {
    const calls: string[] = [];
    const kept = new Map<string, number>();
    const shown: string[] = [];
    let notice: string | null = 'Governed mode now really applies to a bot when you turn it on.';
    const bridge = {
      prepare: (name: string, fresh: boolean) => { calls.push('prepare ' + name + (fresh ? ' fresh' : '')); return Promise.resolve({ changed: true, problems: name === 'nina' ? ['its place in groups: boopis could not finish'] : [] }); },
      setModel: (name: string, provider: string, model: string) => { calls.push('setModel ' + name); (h.describes[name] as Json)['model'] = { provider, default: model }; return Promise.resolve({ provider, model, problems: [] }); },
      release: (name: string) => { calls.push('release ' + name); return Promise.resolve(); },
      notice: () => { const n = notice; notice = null; return Promise.resolve(n); },
      runLimit: (name: string) => { calls.push('runLimit ' + name); return Promise.resolve({ turns: kept.get(name) ?? null, fallback: 10 }); },
      setRunLimit: (name: string, turns: number | null) => { calls.push('setRunLimit ' + name + ' ' + turns); if (turns === null) kept.delete(name); else kept.set(name, turns); return Promise.resolve({ turns: kept.get(name) ?? null, fallback: 10 }); }
    };
    const bots = createLiveBots({ client: h.main as unknown as GatewayClient, linkTo: h.linkTo, now: () => NOW, pollMs: null, bridge, notify: (t) => shown.push(t) });
    return { h, bots, calls, shown };
  }
  it('prepares a bot it makes, restores or switches, releases one it archives or deletes, and shows the host’s notice once', async () => {
    const { h, bots, calls, shown } = bridged();
    await bots.ready; await bots.settled();
    expect(shown).toEqual(['Governed mode now really applies to a bot when you turn it on.']);
    await bots.source.admin!.create({ name: 'kai', role: '', shape: 'drop', color: '#4fc9a8', instructions: '' }, { model: 'nous/hermes-4' });
    expect(calls).toContain('prepare kai fresh');
    await bots.source.admin!.save('kai', { model: 'main/fake-b' });
    expect(calls.at(-1)).toBe('setModel kai');
    const { undo } = await bots.source.admin!.archive('atlas');
    expect(calls.at(-1)).toBe('release atlas');
    await undo();
    expect(calls.at(-1)).toBe('prepare atlas');
    await bots.source.admin!.remove('kai', 'kai');
    expect(calls.at(-1)).toBe('release kai');
    await bots.source.admin!.saveOwn('nina', { cfg: { gov: 'ungoverned' } });
    expect(calls.at(-1)).toBe('prepare nina');
    expect(botOf(bots, 'nina')!.info!.notes.setup).toMatch(/boopis could not finish setting it up/);
    expect(h.own['nina']).toMatchObject({ settings: { gov: 'ungoverned' } });
    expect(calls.filter((c) => c.startsWith('prepare kai'))).toEqual(['prepare kai fresh']);
    expect(calls.filter((c) => c === 'setModel kai')).toHaveLength(2);
    expect(calls.filter((c) => c === 'prepare atlas' || c === 'prepare atlas fresh')).toEqual(['prepare atlas']);
  });
  it('reads and keeps a bot’s cap on turns through the host, and says so where there is no host', async () => {
    const { bots, calls } = bridged();
    await bots.ready; await bots.settled();
    expect(await bots.source.runLimit('atlas')).toEqual({ turns: null, fallback: 10 });
    expect(await bots.source.setRunLimit('atlas', 30)).toEqual({ turns: 30, fallback: 10 });
    expect(await bots.source.runLimit('atlas')).toEqual({ turns: 30, fallback: 10 });
    expect(await bots.source.setRunLimit('atlas', null)).toEqual({ turns: null, fallback: 10 });
    expect(calls.filter((c) => c.includes('Limit'))).toEqual(['runLimit atlas', 'setRunLimit atlas 30', 'runLimit atlas', 'setRunLimit atlas null']);
    await expect(bots.source.runLimit('nobody')).rejects.toThrow(/no teammate/);
    const bare = createLiveBots({ client: new FakeHermes().main as unknown as GatewayClient, now: () => NOW, pollMs: null });
    await bare.ready; await bare.settled();
    expect(await bare.source.runLimit('atlas')).toEqual({ turns: null, fallback: 10 });
    await expect(bare.source.setRunLimit('atlas', 30)).rejects.toThrow(/desktop app/);
  });
  it('prepares a bot that appears while the app runs, made anywhere else, once, and not the ones it had at start', async () => {
    const { h, bots, calls } = bridged();
    await bots.ready; await bots.settled();
    expect(calls.filter((c) => c.startsWith('prepare'))).toEqual([]);
    h.profiles.push({ name: 'iris', path: HOME + '/profiles/iris', description: '' }, { name: 'moss', path: HOME + '/profiles/moss', description: '' });
    (h.main as FakeLink).emit({ type: 'profiles.changed' });
    await new Promise((r) => setTimeout(r, 450));
    await bots.settled();
    expect(calls.filter((c) => c.startsWith('prepare'))).toEqual(['prepare iris fresh', 'prepare moss fresh']);
    (h.main as FakeLink).emit({ type: 'profiles.changed' });
    await new Promise((r) => setTimeout(r, 450));
    await bots.settled();
    expect(calls.filter((c) => c.startsWith('prepare')).length).toBe(2);
  });
});

describe('a bot that is also running a kanban card', () => {
  const NOW = 1_800_000_000;
  const row = (worker: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({ name: 'mira', path: '/h/profiles/mira', worker_session: worker, last_session: null, ...extra }) as never;
  it('is named when the newest worker session is a kanban one that wrote lately', async () => {
    const { workerFrom } = await import('./map-bots');
    expect(workerFrom(row({ id: 's', source: 'kanban', title: 'review the render', last_active: NOW - 10 }), NOW)).toEqual({ title: 'review the render' });
    expect(workerFrom(row({ id: 's', source: 'Kanban', title: '', last_active: NOW - 90 }), NOW)).toEqual({ title: '' });
  });
  it('is not named for a stale one, another kind of worker, or none', async () => {
    const { workerFrom } = await import('./map-bots');
    expect(workerFrom(row({ id: 's', source: 'kanban', title: 'x', last_active: NOW - 91 }), NOW)).toBeNull();
    expect(workerFrom(row({ id: 's', source: 'tool', title: 'x', last_active: NOW }), NOW)).toBeNull();
    expect(workerFrom(row({ id: 's', source: 'kanban', title: 'x' }), NOW)).toBeNull();
    expect(workerFrom(row(null), NOW)).toBeNull();
  });
  it('says what it is doing as a kanban task, on the bot and in its state', async () => {
    const { botFrom } = await import('./map-bots');
    const bot = botFrom({ row: row({ id: 's', source: 'kanban', title: 'review the render', last_active: NOW - 5 }), plugin: undefined, detail: null, jobs: null, sessions: null, notes: {} }, NOW);
    expect(bot.info?.worker).toEqual({ title: 'review the render' });
    expect(bot.state).toBe('working');
    expect(bot.activity).toBe('kanban task: review the render');
  });
});

describe('the hand-off skill is the host\'s', () => {
  it('is never asked for by the UI: the host gives it when it prepares a bot, at creation and at the start-up repair', async () => {
    const { h, bots } = await open();
    h.main.emit({ type: 'profiles.changed', payload: {} } as never);
    await new Promise((r) => setTimeout(r, 600)); await bots.settled();
    expect(h.main.calls.filter((c) => c.method === 'profiles.list').length).toBeGreaterThan(1);
    expect(h.guided).toEqual([]);
    h.main.reconnect();
    await new Promise((r) => setTimeout(r, 50)); await bots.settled();
    expect(h.guided).toEqual([]);
  });
});
