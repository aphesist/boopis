import { Channel } from '@tauri-apps/api/core';
import { commands } from './bindings';
import type { DictationEvent as WireEvent } from './bindings';
import type { DictationEvent, DictationSource } from '../data/provider';
import { logger } from '../core/log';

const log = logger('dictation');

export const REASONS = {
  'no-microphone': { says: 'No microphone found', retry: false },
  'permission-denied': { says: 'Microphone access is off for boopis', retry: false },
  'model-download-failed': { says: 'The speech model could not be downloaded', retry: true },
  'busy': { says: 'Something else is using dictation', retry: true },
  'too-long': { says: 'Dictation stopped at its time limit', retry: true },
  'failed': { says: 'Dictation failed', retry: true }
} as const;
export type DictationReason = keyof typeof REASONS;
const isReason = (r: string): r is DictationReason => Object.hasOwn(REASONS, r);

export interface DictationBridge {
  start(onEvent: (e: WireEvent) => void): Promise<number>;
  stop(id: number): Promise<void>;
}

export function tauriDictationBridge(): DictationBridge {
  return {
    start(onEvent) {
      const events = new Channel<WireEvent>();
      events.onmessage = (e) => { onEvent(e); };
      return commands.dictationStart(events);
    },
    stop: (id) => commands.dictationStop(id)
  };
}

function errorFromWire(e: WireEvent): DictationEvent {
  const code: DictationReason = isReason(e.reason) ? e.reason : 'failed';
  log.info('dictation stopped: ' + code, e.message);
  const capped = code === 'too-long' ? /^[^.]+/.exec(e.message)?.[0] : undefined;
  const retry = REASONS[code].retry && e.retry;
  return { kind: 'error', reason: capped ?? REASONS[code].says, ...(retry ? {} : { retry: false }) };
}

function fromWire(e: WireEvent): DictationEvent | null {
  switch (e.kind) {
    case 'preparing': return { kind: 'preparing', done: e.done ?? 0, total: e.total ?? 0 };
    case 'listening': return { kind: 'listening' };
    case 'level': return { kind: 'level', level: Math.max(0, Math.min(1000, e.level ?? 0)) };
    case 'partial': return { kind: 'partial', text: e.text };
    case 'final': return { kind: 'final', text: e.text };
    case 'error': return errorFromWire(e);
    default: return null;
  }
}

export function hostDictation(bridge: () => DictationBridge = tauriDictationBridge): DictationSource {
  let made: DictationBridge | null = null;
  let silence: (() => void) | null = null;
  return {
    start(_opts, onEvent) {
      const host = (made ??= bridge());
      silence?.();
      let id: number | null = null, cancelled = false, over = false, standing = '';
      const say = (e: DictationEvent): void => { try { onEvent(e); } catch (err) { log.error('a dictation event could not be handled', err); } };
      const askStop = (): void => { if (id !== null && !over) host.stop(id).catch((err: unknown) => { log.warn('the host did not take the stop', err); }); };
      const fail = (): void => { if (over) return; over = true; say({ kind: 'error', reason: REASONS.failed.says }); };
      const onWire = (wire: WireEvent): void => {
        if (over) return;
        const e = fromWire(wire);
        if (!e) {
          if (wire.kind !== 'ended') return;
          over = true;
          if (cancelled && standing) say({ kind: 'final', text: standing });
          return;
        }
        if (cancelled && e.kind !== 'final' && e.kind !== 'error') return;
        if (e.kind === 'error') over = true;
        standing = e.kind === 'partial' ? e.text : e.kind === 'final' ? '' : standing;
        if (cancelled && e.kind === 'final') over = true;
        say(e);
      };
      silence = () => { over = true; };
      let asked: Promise<number>;
      try { asked = host.start(onWire); } catch (err) { asked = Promise.reject(err instanceof Error ? err : new Error(String(err))); }
      asked.then((got) => {
        id = got;
        if (cancelled) host.stop(got).catch((err: unknown) => { log.warn('the host did not take the stop', err); });
      }, (err: unknown) => { log.warn('the host did not start a dictation', err); fail(); });
      return () => {
        if (cancelled) return;
        cancelled = true;
        askStop();
      };
    }
  };
}
