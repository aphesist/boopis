import approvalFrames from './fixtures/approval.frames.json';
import turnFrames from './fixtures/turn-with-tool.frames.json';
import type { Connected, HostBridge } from './bridge';

export const recorded = { turn: turnFrames as unknown as Record<string, unknown>[], approval: approvalFrames as unknown as { dir: string; frame: Record<string, unknown> }[] };

export class FakeHost implements HostBridge {
  sent: { connectionId: number; frame: Record<string, unknown> }[] = [];
  private onFrame: (f: unknown) => void = () => undefined;
  disconnected: number[] = [];
  describe: unknown = { instance_id: 'inst', capabilities: ['event-replay-v1'], session_create: { parameters: S0_CREATE_PARAMS } };
  private methods = new Map<unknown, { method: string; params: unknown }>();
  failConnect: unknown = null;
  autoReply: ((frame: Record<string, unknown>) => void) | null = null;

  connect(_profile: string | null, onFrame: (f: unknown) => void): Promise<Connected> {
    if (this.failConnect) return Promise.reject(this.failConnect);
    this.onFrame = onFrame;
    return Promise.resolve({ connectionId: 1, describe: this.describe });
  }
  send(connectionId: number, frame: unknown): Promise<void> {
    const f = frame as Record<string, unknown>;
    this.sent.push({ connectionId, frame: f });
    if (typeof f['method'] === 'string' && f['id'] !== undefined) this.methods.set(f['id'], { method: f['method'], params: f['params'] });
    this.autoReply?.(f);
    return Promise.resolve();
  }
  disconnect(connectionId: number): Promise<void> { this.disconnected.push(connectionId); return Promise.resolve(); }

  emit(frame: unknown): void { this.onFrame(frame); }
  result(id: unknown, result: unknown): void {
    const asked = this.methods.get(id);
    this.emit({ jsonrpc: '2.0', id, result: asked?.method === 'plugin.boopis.describe' ? s0Describe(asked.params, result) : result });
  }
  error(id: unknown, code: number, message: string, data?: unknown): void { this.emit({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } }); }
  event(type: string, session_id: string, payload: Record<string, unknown> = {}, seq = 0): void {
    this.emit({ jsonrpc: '2.0', method: 'event', params: { type, session_id, payload, seq, replay_epoch: 'e1' } });
  }
  last(method: string): Record<string, unknown> | undefined { return [...this.sent].reverse().find((s) => s.frame['method'] === method)?.frame; }
}

export const S0_CREATE_PARAMS = ['checkpoints', 'client', 'cwd', 'cwd_explicit', 'model', 'provider', 'reasoning', 'request_id', 'skills', 'source', 'title', 'toolsets', 'yolo'];
export function s0Describe(params: unknown, said: unknown): unknown {
  const r = (said && typeof said === 'object' ? said : {}) as Record<string, unknown>;
  const caps = Array.isArray(r['capabilities']) ? r['capabilities'] as string[] : [];
  const out: Record<string, unknown> = { hx: { ok: true }, approvals: { mode: 'manual' }, ...r, capabilities: [...new Set([...caps, 'careful.set', 'continue.arm', 'continue.chain', 'checkpoint.rewind'])] };
  const cwd = (params as { cwd?: unknown } | null)?.cwd;
  if (typeof cwd === 'string') { out['folder'] ??= { cwd, gate: { command: true, trusted: true } }; out['sandbox'] ??= { ok: true }; }
  return out;
}

import sessionFrames from '../../tests/fixtures/frames/session.frames.json';
import unpricedFrames from '../../tests/fixtures/frames/unpriced.frames.json';
import formsFrames from '../../tests/fixtures/frames/forms.frames.json';
import modsFrames from '../../tests/fixtures/frames/mods.frames.json';
import requestsFrames from '../../tests/fixtures/frames/requests.frames.json';
import type { RecordedFrame } from './replay';

export const fixtures = { session: sessionFrames as unknown as RecordedFrame[], unpriced: unpricedFrames as unknown as RecordedFrame[], forms: formsFrames as unknown as RecordedFrame[], mods: modsFrames as unknown as RecordedFrame[], requests: requestsFrames as unknown as RecordedFrame[] };

export function resultOf<T>(frames: readonly RecordedFrame[], method: string, n = 0): T {
  const outs = frames.filter((r) => r.dir === 'out' && r.frame['method'] === method);
  const out = outs[n];
  if (!out) throw new Error('the recording has no ' + method);
  const res = frames.find((r) => r.dir === 'in' && r.frame['id'] === out.frame['id'] && 'result' in r.frame);
  if (!res) throw new Error('no result for ' + method);
  return res.frame['result'] as T;
}
export function eventsOf(frames: readonly RecordedFrame[], type: string): { session_id?: string; payload: Record<string, unknown> }[] {
  return frames.filter((r) => r.dir === 'in' && r.frame['method'] === 'event' && (r.frame['params'] as { type: string }).type === type).map((r) => r.frame['params'] as { session_id?: string; payload: Record<string, unknown> });
}
export const turnEvents = (frames: readonly RecordedFrame[]): GatewayEventLike[] => frames.filter((r) => r.dir === 'in' && r.frame['method'] === 'event').map((r) => r.frame['params'] as GatewayEventLike);
export interface GatewayEventLike { type: string; session_id?: string; payload?: Record<string, unknown>; [k: string]: unknown }
