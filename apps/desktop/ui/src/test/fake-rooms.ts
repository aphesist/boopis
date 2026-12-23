import type { Bot, GroupsEvent } from '../data';
import type { GatewayClient, GatewayEvent } from '../host/gateway';
import type { RoomsBridge } from '../host/rooms-bridge';
import { createLiveGroups } from '../host/live/groups';

export type Json = Record<string, any>;
const bot = (id: string, name = id): Bot => ({ id, name, role: '', shape: 'circle', color: '#fff', state: 'idle', attention: null, paused: false, activity: '', spent: '', last: null, ideas: [], cfg: { instructions: '', gov: 'governed', model: '', cap: '0.6', cron: '', channels: {}, approvals: {}, workspace: 'worktree' } });
export const BOTS = [bot('atlas'), bot('nina', 'Nina'), bot('kai')];

export class FakeEngine {
  context: Record<string, unknown> | null = null;
  calls: { method: string; params: Json }[] = [];
  rooms: Json[] = [];
  logs: Record<string, Json[]> = {};
  working = false;
  activity: Json[] = [];
  driver = true;
  subs = new Set<(e: GatewayEvent) => void>();
  private seq = 0;
  push(room: string, kind: string, payload: Json, actor: Json = { kind: 'gateway', id: 'g' }): Json {
    const e = { room_id: room, seq: ++this.seq, event_id: 'e' + this.seq, kind, actor, payload, created_at: 1763546400 + this.seq };
    (this.logs[room] ??= []).push(e);
    return e;
  }
  client = {
    request: (m: string, p: Json) => this.call(m, p),
    requestRaw: (m: string, p: Json) => this.call(m, p),
    onEvent: (fn: (e: GatewayEvent) => void) => { this.subs.add(fn); return () => this.subs.delete(fn); },
    onState: () => () => undefined
  } as unknown as GatewayClient;
  async call(method: string, p: Json): Promise<unknown> {
    this.calls.push({ method, params: p });
    switch (method) {
      case 'groups.capabilities': return { driver: this.driver };
      case 'groups.list': return { rooms: this.rooms, next_offset: null };
      case 'groups.create': {
        const room = { room_id: p['room_id'], name: p['name'], members: p['members'], authority_gateway_id: 'g', authority_epoch: 1, revision: 1, created_at: 1, updated_at: 1 };
        this.rooms.push(room);
        return { room };
      }
      case 'groups.rename': { const r = this.rooms.find((x) => x['room_id'] === p['room_id']) as Json; r['name'] = p['name']; r['revision']++; return { room: r }; }
      case 'groups.send': return { event: this.push(p['room_id'], 'message.user', p['payload'], { kind: 'user', id: 'u' }), accepted: true };
      case 'groups.log': {
        const all = (this.logs[p['room_id']] ?? []).filter((e) => e['seq'] > p['since_seq']);
        return { events: all, cursor: all.at(-1)?.['seq'] ?? p['since_seq'], latest_seq: all.at(-1)?.['seq'] ?? 0, has_more: false, authority: { gateway_id: 'g', epoch: 1 } };
      }
      case 'groups.state': return { room: this.rooms.find((x) => x['room_id'] === p['room_id']), driver_status: { working: this.working, member_activity: this.activity }, ...(this.context ? { context: this.context } : {}) };
      case 'groups.stop': case 'groups.continue': return { cancelled: 1 };
      default: throw new Error('unknown method ' + method);
    }
  }
  emit(ev: GatewayEvent): void { for (const f of this.subs) f(ev); }
}
export const room = (id: string, name: string, profiles: string[]): Json => ({ room_id: id, name, members: profiles.map((x) => ({ member_id: x, profile: x, handle: x, display_name: x === 'nina' ? 'Nina' : x })), authority_gateway_id: 'g', authority_epoch: 1, revision: 1, created_at: 1, updated_at: 1 });
export const tickAll = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

export async function open(setup?: (e: FakeEngine) => void, bridge?: RoomsBridge) {
  const e = new FakeEngine();
  setup?.(e);
  const g = createLiveGroups({ client: e.client, bots: () => BOTS, now: () => new Date('2026-11-19T10:00:00Z'), pollMs: null, ...(bridge ? { bridge } : {}) });
  const events: GroupsEvent[] = [];
  g.source.subscribe((x) => events.push(x));
  await g.ready; await g.settled();
  return { e, g, events };
}
