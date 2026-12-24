import { commands, events } from './bindings';
import type { HeldMessage } from './bindings';
import { asHostError } from './bridge';

export type RoomsCommands = Pick<typeof commands, 'roomSettingsGet' | 'roomSettingsSet' | 'roomSend' | 'roomUnhold' | 'roomSendNow' | 'roomHeld'>;
export type { HeldMessage };

export interface RoomSendResult { status: 'sent' | 'held'; eventId: string; held: HeldMessage[] }

export interface RoomsBridge {
  get(roomId: string): Promise<{ rounds: number | null; fallback: number }>;
  set(roomId: string, rounds: number | null): Promise<{ rounds: number | null; fallback: number }>;
  send(roomId: string, text: string, now: boolean): Promise<RoomSendResult>;
  unhold(roomId: string, id: string): Promise<{ text: string | null; held: HeldMessage[] }>;
  sendNow(roomId: string, id: string): Promise<RoomSendResult>;
  held(roomId: string): Promise<HeldMessage[]>;
  onHeld(fn: (roomId: string, held: HeldMessage[]) => void): Promise<() => void>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriRoomsBridge(api: RoomsCommands = commands): RoomsBridge {
  const view = (v: { max_rounds: number | null; default_max_rounds: number }): { rounds: number | null; fallback: number } => ({ rounds: v.max_rounds, fallback: v.default_max_rounds });
  const sent = (v: { status: string; event_id: string; held: HeldMessage[] }): RoomSendResult => ({ status: v.status === 'held' ? 'held' : 'sent', eventId: v.event_id, held: v.held });
  return {
    get: async (id) => view(await call(api.roomSettingsGet(id))),
    set: async (id, rounds) => view(await call(api.roomSettingsSet(id, rounds))),
    send: async (id, text, now) => sent(await call(api.roomSend(id, text, now))),
    unhold: async (id, held) => call(api.roomUnhold(id, held)),
    sendNow: async (id, held) => sent(await call(api.roomSendNow(id, held))),
    held: async (id) => call(api.roomHeld(id)),
    onHeld: (fn) => events.roomHeldEvent.listen((e) => { fn(e.payload.room_id, e.payload.held); })
  };
}
