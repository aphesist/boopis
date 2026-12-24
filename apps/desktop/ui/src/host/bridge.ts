import { Channel } from '@tauri-apps/api/core';
import { commands } from './bindings';
import type { Frame } from './bindings';
import { keepDetail, sentenceFor } from './errors';
import { logger } from '../core/log';

const log = logger('bridge');

export interface Connected {
  connectionId: number;
  describe: unknown;
}

export class HostError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'HostError';
    this.code = code;
  }
}

export interface HostBridge {
  connect(profile: string | null, onFrame: (frame: unknown) => void): Promise<Connected>;
  send(connectionId: number, frame: unknown): Promise<void>;
  disconnect(connectionId: number): Promise<void>;
}

export function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function asHostError(e: unknown): HostError {
  if (e instanceof HostError) return e;
  if (e && typeof e === 'object' && 'code' in e && 'message' in e) {
    const { code, message } = e as { code: unknown; message: unknown };
    return new HostError(String(code), String(message));
  }
  const raw = e instanceof Error ? e.message : String(e);
  keepDetail('hx.host.unknown', raw);
  return new HostError('hx.host.unknown', sentenceFor('hx.host.unknown'));
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

const droppedAsSlow = (f: unknown): boolean => {
  const p = (f as { method?: unknown; params?: { type?: unknown; payload?: { state?: unknown; reason?: unknown } } } | null);
  return p?.method === 'event' && p.params?.type === 'connection.state' && p.params.payload?.state === 'degraded' && p.params.payload.reason === 'slow_consumer';
};

export function tauriBridge(reload: () => void = () => { location.reload(); }): HostBridge {
  return {
    async connect(profile, onFrame) {
      const frames = new Channel<Frame>();
      let id: number | null = null, owed = 0;
      const ack = (n: number): void => { if (id === null) { owed += n; return; } for (let i = 0; i < n; i++) commands.gatewayAck(id).catch(() => undefined); };
      frames.onmessage = (message) => {
        const batch: unknown[] = Array.isArray(message) ? message as unknown[] : [message];
        let slow = false;
        for (const f of batch) {
          if (droppedAsSlow(f)) slow = true;
          try { onFrame(f); } catch (e) { log.error('a frame from the host could not be handled', e); }
        }
        ack(1);
        if (slow) reload();
      };
      const done = await call(commands.gatewayConnect(profile, frames));
      id = done.connection_id;
      if (owed) { const n = owed; owed = 0; ack(n); }
      return { connectionId: done.connection_id, describe: done.describe };
    },
    async send(id, frame) { await call(commands.gatewaySend(id, frame)); },
    async disconnect(id) { await call(commands.gatewayDisconnect(id)); }
  };
}
