import type { BotsEvent } from '../../data';
import { HostError } from '../../host/bridge';
import type { BotsBridge } from '../../host/bots-bridge';
import type { GatewayClient, GatewayEvent } from '../../host/gateway';
import { createLiveBots } from '../../host/live/bots';
import type { LiveBots } from '../../host/live/bots';

export const NOW = new Date('2026-11-19T10:00:00Z');
const SEC = NOW.getTime() / 1000;
export const HOME = '/home/u/.hermes';
export type Json = Record<string, any>;

export class FakeLink {
  calls: { method: string; params: Json }[] = [];
  closed = false;
  private subs = new Set<(e: GatewayEvent) => void>();
  constructor(private readonly handle: (method: string, params: Json) => unknown) {}
  request(method: string, params: Json): Promise<unknown> { return this.requestRaw(method, params); }
  async requestRaw(method: string, params: Json): Promise<unknown> { this.calls.push({ method, params }); return this.handle(method, params); }
  onEvent(fn: (e: GatewayEvent) => void): () => void { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private states = new Set<(s: { phase: string; reconnected?: boolean }) => void>();
  onState(fn: (s: { phase: string; reconnected?: boolean }) => void): () => void { this.states.add(fn); return () => { this.states.delete(fn); }; }
  close(): Promise<void> { this.closed = true; return Promise.resolve(); }
  emit(ev: GatewayEvent): void { for (const f of this.subs) f(ev); }
  reconnect(): void { for (const f of this.states) f({ phase: 'ready', reconnected: true }); }
}

export class FakeHermes {
  profiles: Json[] = [
    { name: 'default', path: HOME, is_default: true, description: '' },
    { name: 'atlas', path: HOME + '/profiles/atlas', description: 'reviews pull requests', provider: '', model: '', last_session: { id: 's1', title: 'review billing', last_active: SEC - 30, message_count: 4 } },
    { name: 'nina', path: HOME + '/profiles/nina', description: 'deploys', display_name: 'Nina', last_session: { id: 's2', title: 'old', last_active: SEC - 7200 } }
  ];
  describes: Record<string, Json> = {
    atlas: { name: 'atlas', description: 'reviews pull requests', soul: 'You review.\n', model: { provider: 'main', default: 'fake-a' }, skills: [{ name: 'git', enabled: true }, { name: 'web', enabled: false }], toolsets: [{ name: 'terminal', label: 'Terminal', enabled: true }], mcp_servers: [{ name: 'fs', enabled: true }] },
    nina: { name: 'nina', description: 'deploys', soul: '', model: { provider: '', default: '' }, skills: [], toolsets: [] }
  };
  jobs: Record<string, Json[]> = { atlas: [{ job_id: 'j1', name: 'morning', schedule: '0 9 * * 1-5', prompt_preview: 'Review what changed', enabled: true, next_run_at: '2026-11-19T12:00:00Z', deliver: ' room:g-paper-past-@atlas ' }], nina: [] };
  own: Record<string, Json> = { atlas: { look: { shape: 'triangle', color: '#f23b5a', eyes: 'pill' }, settings: { gov: 'ungoverned' } } };
  archived: Record<string, Json> = {};
  failProfilesList = false;
  createGate: Promise<void> | null = null;
  deleteGate: Promise<void> | null = null;
  failOwn = false;
  guided: string[] = [];
  problems: Record<string, string> = {};
  failLink = false;
  main = new FakeLink((m, p) => this.mainCall(m, p));
  links = new Map<string, FakeLink>();
  linkOpens: string[] = [];

  extraProviders: Json[] = [];
  linkTo = (profile: string): Promise<GatewayClient> => {
    this.linkOpens.push(profile);
    if (this.failLink) return Promise.reject(new Error('the gateway does not serve ' + profile));
    const l = new FakeLink((m, p) => this.linkCall(profile, m, p));
    this.links.set(profile, l);
    return Promise.resolve(l as unknown as GatewayClient);
  };
  private mainCall(method: string, p: Json): unknown {
    switch (method) {
      case 'profiles.list': if (this.failProfilesList) throw new Error('gateway down'); return { profiles: this.profiles };
      case 'profiles.describe': return this.describes[p['name']] ?? (() => { throw new Error('not found'); })();
      case 'model.options': return { providers: [{ slug: 'main', name: 'Main', models: ['fake-a', 'fake-b'], authenticated: true }, { slug: 'nous', name: 'Nous', models: ['hermes-4'], featured_models: ['hermes-4'], authenticated: true }, { slug: 'old', name: 'Old', models: ['x'], authenticated: false }, ...this.extraProviders], provider: 'main', model: 'fake-a' };
      case 'profiles.create': {
        this.profiles.push({ name: p['name'], path: HOME + '/profiles/' + p['name'], description: p['description'] });
        this.describes[p['name']] = { name: p['name'], description: p['description'], soul: p['soul'] ?? '', model: { provider: p['provider'] ?? '', default: p['model'] ?? '' }, skills: [], toolsets: [] };
        this.jobs[p['name']] = [];
        const made = { ok: true, name: p['name'], path: HOME + '/profiles/' + p['name'], model_set: !!p['model'], mirrored: {}, warnings: [] };
        return this.createGate ? this.createGate.then(() => made) : made;
      }
      case 'profiles.configure': {
        const d = this.describes[p['name']] as Json;
        const applied: Json = {};
        if ('soul' in p) { d['soul'] = p['soul']; applied['soul'] = true; }
        if ('description' in p) { d['description'] = p['description']; (this.profiles.find((x) => x['name'] === p['name']) as Json)['description'] = p['description']; applied['description'] = true; }
        if ('model' in p) { d['model'] = { provider: p['provider'], default: p['model'] }; applied['model'] = true; }
        return { ok: true, applied };
      }
      case 'plugin.boopis.bots.read': if (this.failOwn) throw new Error('the plugin is not there'); return { root: HOME, bots: this.profiles.filter((x) => !x['is_default']).map((x) => ({ name: x['name'], path: x['path'], record: this.own[x['name']] ?? null, problem: this.problems[x['name']] ?? null, archived: this.archived[x['name']] ?? null })) };
      case 'plugin.boopis.bots.write': { this.own[p['name']] = { ...(this.own[p['name']] ?? {}), ...(p['look'] ? { look: p['look'] } : {}), ...(p['settings'] ? { settings: { ...(this.own[p['name']]?.['settings'] ?? {}), ...p['settings'] } } : {}), ...(p['approvals'] ? { approvals: p['approvals'] } : {}), ...(p['display'] ? { display: p['display'] } : {}) }; return { record: this.own[p['name']] }; }
      case 'plugin.boopis.bots.guide': this.guided.push(p['name']); return { skill: 'boopis-handoffs', version: 2, written: true };
      case 'plugin.boopis.bots.toolsets': return { on: p['on'], off: p['off'], platforms: ['cli', 'api_server'] };
      case 'plugin.boopis.bots.project': if (p['project'] === '/nowhere') throw new Error('/nowhere is not a folder on this computer'); return { project: p['project'] };
      case 'plugin.boopis.bots.inspect': return { path: HOME + '/profiles/' + p['name'], bytes: 3 * 1024 * 1024, files: 240, truncated: false, has_sessions: true, memory_files: 2, skills: 9, boopis_bytes: 300 };
      case 'plugin.boopis.bots.archive': {
        const to = 'archived--' + p['name'];
        const row = this.profiles.find((x) => x['name'] === p['name']) as Json;
        row['name'] = to; row['path'] = HOME + '/profiles/' + to;
        this.archived[to] = { name: p['name'], at: '2026-11-19T10:00:00+00:00', paused_jobs: p['paused_jobs'] };
        this.jobs[to] = this.jobs[p['name']] ?? []; this.own[to] = this.own[p['name']] ?? {};
        return { name: to, path: row['path'], was: p['name'] };
      }
      case 'plugin.boopis.bots.restore': {
        const row = this.profiles.find((x) => x['name'] === p['name']) as Json;
        const rec = this.archived[p['name']] as Json;
        const was = rec['name'] as string;
        row['name'] = was; row['path'] = HOME + '/profiles/' + was;
        const paused = rec['paused_jobs'];
        delete this.archived[p['name']]; this.jobs[was] = this.jobs[p['name']] ?? []; this.own[was] = this.own[p['name']] ?? {};
        return { name: was, path: row['path'], paused_jobs: paused };
      }
      case 'plugin.boopis.bots.delete': {
        if (p['confirm'] !== p['name']) throw new Error('hx.bots.refused');
        const done = (): Json => { this.profiles = this.profiles.filter((x) => x['name'] !== p['name']); return { deleted: p['name'] }; };
        return this.deleteGate ? this.deleteGate.then(done) : done();
      }
      default: throw new Error('unknown method ' + method);
    }
  }
  private linkCall(profile: string, method: string, p: Json): unknown {
    const jobs = (this.jobs[profile] ??= []);
    if (method === 'session.list') return { sessions: [{ id: 's1', title: 'review billing', started_at: SEC - 600, message_count: 4 }, { id: 's0', title: '', preview: 'first words', started_at: SEC - 86400 * 2, source: 'cron' }] };
    const link = this.links.get(profile) as FakeLink;
    if (method === 'session.create') return { session_id: 'gw-' + profile, stored_session_id: 'st-' + profile, message_count: 0, messages: [], info: {} };
    if (method === 'prompt.submit') {
      queueMicrotask(() => {
        const ev = (type: string, payload: Json): void => link.emit({ type, session_id: p['session_id'], payload });
        ev('message.start', {});
        if (p['text'] === 'deploy') ev('approval.request', { prompt_id: 'a1', command: 'make deploy', description: 'ships it', execution_generation: 3 });
        else if (p['text'] === 'fail') { const raw = "⚠️ Unknown provider 'claude-subscription-directsdk-experimental'. Check 'hermes model' for available providers."; ev('message.delta', { text: raw }); ev('message.complete', { text: raw, status: 'error', error: raw }); }
        else { ev('tool.start', { name: p['text'] === 'fetch' ? 'mcp__fetch__fetch' : 'git' }); ev('message.delta', { text: 'On ' }); ev('message.delta', { text: 'it.' }); ev('message.complete', { text: 'On it.' }); }
      });
      return { ok: true };
    }
    if (method === 'session.resume') return { session_id: 'gw2-' + profile, stored_session_id: p['session_id'], message_count: 3, messages: [{ role: 'user', text: 'review billing', timestamp: SEC - 600 }, { role: 'tool', name: 'git' }, { role: 'assistant', text: 'Looks fine.' }], info: {} };
    if (method === 'approval.respond' || method === 'session.interrupt') return { ok: true };
    if (method !== 'cron.manage') throw new Error('unexpected ' + method);
    switch (p['action']) {
      case 'list': return { success: true, jobs: jobs.map((j) => ({ ...j })) };
      case 'add': { const j = { job_id: 'j' + (jobs.length + 5), name: p['name'], schedule: p['schedule'], prompt_preview: p['prompt'], enabled: true }; jobs.push(j); return { success: true, job_id: j.job_id }; }
      case 'remove': this.jobs[profile] = jobs.filter((j) => j['job_id'] !== p['name']); return { success: true };
      case 'pause': case 'resume': { const j = jobs.find((x) => x['job_id'] === p['name']); if (!j) return { error: 'no such job' }; j['enabled'] = p['action'] === 'resume'; return { success: true }; }
      default: throw new Error('action');
    }
  }
}

export async function open(h = new FakeHermes(), bridge: BotsBridge | null = null): Promise<{ h: FakeHermes; bots: LiveBots; events: BotsEvent[] }> {
  const bots = createLiveBots({ client: h.main as unknown as GatewayClient, linkTo: h.linkTo, now: () => NOW, pollMs: null, bridge });
  const events: BotsEvent[] = [];
  bots.source.subscribe((e) => events.push(e));
  await bots.ready; await bots.readModels(); await bots.settled();
  return { h, bots, events };
}
export const botOf = (b: LiveBots, id: string) => b.source.snapshot().bots.find((x) => x.id === id);

export function modelHost(h: FakeHermes, answer: (name: string, provider: string, model: string, confirm: boolean) => { code: string; message: string } | null = () => null) {
  const calls: string[] = [];
  const bridge: BotsBridge = {
    prepare: (name, fresh) => { calls.push('prepare ' + name + (fresh ? ' fresh' : '')); return Promise.resolve({ changed: true, problems: [] }); },
    setModel: (name, provider, model, confirm) => {
      calls.push('setModel ' + name + ' ' + provider + '/' + model + (confirm ? ' confirmed' : ''));
      const no = answer(name, provider, model, confirm);
      if (no) return Promise.reject(new HostError(no.code, no.message));
      (h.describes[name] as Json)['model'] = { provider, default: model };
      return Promise.resolve({ provider, model, problems: [] });
    },
    release: () => Promise.resolve(),
    notice: () => Promise.resolve(null),
    runLimit: () => Promise.resolve({ turns: null, fallback: 10 }),
    setRunLimit: () => Promise.resolve({ turns: null, fallback: 10 })
  };
  return { bridge, calls };
}
