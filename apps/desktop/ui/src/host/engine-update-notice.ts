import { events } from './bindings';

export interface EngineUpdate { state: string; message: string }
export interface NoticeAction { label: string; onClick: () => void }

export async function listenEngineUpdates(
  show: (text: string, action?: NoticeAction) => void,
  setUp: () => void,
  listen: (cb: (u: EngineUpdate) => void) => Promise<() => void> = (cb) => events.engineUpdateEvent.listen((e) => { cb(e.payload); })
): Promise<() => void> {
  return listen((u) => {
    if (u.state === 'failed') show(u.message, { label: 'Set up', onClick: setUp });
    else show(u.message);
  });
}
