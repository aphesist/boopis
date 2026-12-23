import { GatewayClient } from '../gateway';
import { createLiveProvider } from '../live-provider';
import type { LiveProvider } from '../live-provider';
import { createMockProvider } from '../../data/mock-provider';
import type { ThreadLine } from '../../data/session-s0';
import { FakeHost, S0_CREATE_PARAMS } from '../testing';

interface Row { id: string; title: string; hidden: boolean; started_at: number; revision: number; messages: { role: string; text: string; row_id: number }[]; parent: string | null; careful: string | null }

export class EngineDouble extends FakeHost {
  rows = new Map<string, Row>();
  attached = new Set<string>();
  pending: { admission_id: string; status: string; execution_generation: number }[] = [];
  resolved: unknown[] = [];
  gate = true;
  refused: unknown[] = [];
  chainFails = false;
  private made = 0;

  constructor() {
    super();
    this.describe = { instance_id: 'inst', capabilities: ['plugin-rpc-v1'], session_create: { parameters: S0_CREATE_PARAMS } };
    this.autoReply = (f) => { this.answer(f['id'], String(f['method']), (f['params'] ?? {}) as Record<string, unknown>); };
  }
  add(id: string, title: string, started_at: number, messages: [string, string][] = []): Row {
    const row: Row = { id, title, hidden: false, started_at, revision: 1, messages: messages.map(([role, text], i) => ({ role, text, row_id: i + 1 })), parent: null, careful: 'supervised' };
    this.rows.set(id, row);
    return row;
  }
  private refuse(id: unknown, reason: string, more: Record<string, unknown> = {}): void { this.error(id, 4001, reason, { reason, ...more }); }
  private answer(id: unknown, method: string, p: Record<string, unknown>): void {
    const sid = String(p['session_id'] ?? ''), row = this.rows.get(sid);
    switch (method) {
      case 'session.list': this.result(id, { sessions: [...this.rows.values()].filter((r) => p['include_hidden'] === true || !r.hidden).sort((a, b) => b.started_at - a.started_at).map((r) => ({ id: r.id, session_id: r.id, title: r.title, started_at: r.started_at })) }); return;
      case 'session.create': {
        if (typeof p['cwd'] !== 'string' || !p['cwd'].startsWith('/') || p['cwd'].includes('gone')) { this.refuse(id, 'invalid_params', { field: 'cwd', detail: 'must be an absolute path to an existing directory' }); return; }
        const r = this.add('local-' + (++this.made).toString(16).padStart(4, '0'), '', 1000 + this.made);
        r.careful = null; this.attached.add(r.id);
        this.result(id, { session_id: r.id, subscription_id: 'sub-' + r.id, info: { model: 'claude-opus-5-6', cwd: p['cwd'] }, revision: r.revision, execution_generation: 0 }); return;
      }
      case 'session.resume':
        if (!row) { this.refuse(id, 'not_found'); return; }
        this.attached.add(sid);
        this.result(id, { session_id: sid, subscription_id: 'sub-' + sid, message_count: row.messages.length, messages: row.messages, pending: this.pending, info: { model: 'claude-opus-5-6', cwd: '/work/proj' }, revision: row.revision, execution_generation: 1 }); return;
      case 'session.detach': if (p['subscription_id'] !== 'sub-' + sid) this.refuse(id, 'invalid_params'); else { this.attached.delete(sid); this.result(id, { detached: true }); } return;
      case 'session.transcript': this.result(id, { rows: row?.messages ?? [], next_cursor: 'c' }); return;
      case 'session.mutate': {
        if (!row) { this.refuse(id, 'not_found'); return; }
        if (p['expected_revision'] !== row.revision) { this.refuse(id, 'revision_conflict', { revision: row.revision, execution_generation: 1 }); return; }
        const set = p['payload'] as { title?: string; hidden?: boolean };
        if (set.title && [...this.rows.values()].some((r) => r !== row && r.title === set.title)) { this.refuse(id, 'invalid_params'); return; }
        if (set.title !== undefined) row.title = set.title;
        if (set.hidden !== undefined) row.hidden = set.hidden;
        this.result(id, { session_id: sid, revision: ++row.revision, execution_generation: 1 }); return;
      }
      case 'prompt.submit':
        if (!this.attached.has(sid) || !row) { this.refuse(id, 'permission_denied'); return; }
        row.messages.push({ role: 'user', text: String(p['text']), row_id: row.messages.length + 1 });
        this.result(id, { status: 'queued' }); return;
      case 'prompt.resolve_unknown': if (p['execution_generation'] !== this.pending[0]?.execution_generation) { this.refuse(id, 'stale_generation'); return; } this.resolved.push(p); this.pending = []; this.result(id, { status: 'terminal' }); return;
      case 'plugin.boopis.mode.set': if (row) row.careful = String(p['careful']); this.result(id, {}); return;
      case 'plugin.boopis.continue.arm': if (row) row.parent = String(p['parent_session_id']); this.result(id, { armed: true, tokens_est: 127 }); return;
      case 'plugin.boopis.continue.chain': { if (this.chainFails) { this.error(id, -32000, 'the link was lost', { code: 'hx.engine.unavailable' }); return; } const chain: { session_id: string }[] = []; for (let r = row; r; r = r.parent ? this.rows.get(r.parent) : undefined) chain.unshift({ session_id: r.id }); this.result(id, { chain }); return; }
      case 'plugin.boopis.turns.models': this.result(id, { turns: [], refused: this.refused }); return;
      case 'plugin.boopis.describe': this.result(id, row ? { session: { session_id: sid, mode: row.careful === 'full' ? 'ungoverned' : 'governed', careful: row.careful, surface: 'session', cwd: '/work/proj' } } : typeof p['cwd'] === 'string' ? { folder: { cwd: p['cwd'], gate: { command: this.gate, trusted: this.gate } }, sandbox: { ok: true } } : {}); return;
      default: if (method.startsWith('plugin.boopis.')) this.result(id, {}); else this.error(id, -32601, 'unknown method: ' + method, { reason: 'unknown_method' });
    }
  }
  say(sid: string, text: string): void {
    const row = this.rows.get(sid);
    row?.messages.push({ role: 'assistant', text, row_id: row.messages.length + 1 });
    this.event('message.start', sid); this.event('message.complete', sid, { text, outcome: 'completed' });
  }
  state(payload: Record<string, unknown>): void { this.emit({ jsonrpc: '2.0', method: 'event', params: { type: 'connection.state', payload } }); }
  die(): void { this.attached.clear(); this.state({ state: 'degraded', attempts: 1, error: { code: 'hx.engine.unavailable', message: 'boopis\'s engine is not answering.' } }); }
  back(): void { this.state({ state: 'ready', reconnected: true }); }
}

export const META = { governed: false, smart: false, model: '', assume: [] };
export const tick = async (n = 12): Promise<void> => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
export async function live(engine: EngineDouble, folder = '/work/proj'): Promise<LiveProvider> {
  const client = new GatewayClient(engine);
  await client.connect();
  const provider = createLiveProvider({ defaultFolder: folder, client, mock: createMockProvider({ simulate: false }), botsPollMs: null });
  await provider.ready;
  return provider;
}
export const failures = (p: LiveProvider, id: string): Extract<ThreadLine, { kind: 'failed' }>[] => (p.sessions.conversation(id).snapshot().lines ?? []).filter((l): l is Extract<ThreadLine, { kind: 'failed' }> => l.kind === 'failed');
export const texts = (p: LiveProvider, id: string): string[] => p.sessions.conversation(id).snapshot().turns.map((t) => (t.role === 'user' ? t.text : t.paragraphs.join(' ')));
