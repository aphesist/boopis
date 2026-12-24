import { Channel } from '@tauri-apps/api/core';
import type { ScreenSource } from '../../data/places';
import { kit } from '@boopis/ui';
import { logger } from '../../core/log';
import { commands } from '../bindings';
import type { GatewayClient } from '../gateway';
import { keepWaiting } from './holds';
import { sweepHeld } from './holds-sweep';
import type { Viewer, Wire } from './screen';
import { screenSource } from './screen';

export function liveScreen(request: (method: string, params: Record<string, unknown>) => Promise<unknown>, linkTo?: (bot: string) => Promise<GatewayClient>): ScreenSource {
  const listening = new Map<string, () => void>();
  const live = new Set<string>();
  const log = logger('screen-host');
  const sweep = (again: boolean): void => { if (linkTo) void sweepHeld(() => commands.screenLeft(), (b) => commands.screenSwept(b), linkTo).catch((e: unknown) => { log.debug('held calls were not looked for', e); if (again) setTimeout(() => { sweep(false); }, 8000); }); };
  sweep(true);
  let viewer: ((holder: HTMLElement, channel: import('./screen').Channel) => Viewer) | null = null;
  return screenSource({
    watch: async (bot, on) => {
      viewer = (await import('./screen-rfb')).novnc;
      const events = new Channel<Wire>();
      events.onmessage = on;
      const token = await commands.screenWatch(bot, events);
      live.add(token);
      if (linkTo) void linkTo(bot).then((l) => { if (listening.has(token) || !live.has(token)) return; listening.set(token, keepWaiting(bot, l, (e) => { log.warn('a held call was not let go', e); })); }, (e: unknown) => { log.debug('no link to listen on', e); });
      return token;
    },
    send: (token, bytes) => commands.screenSend(token, bytes),
    stop: (token) => { live.delete(token); listening.get(token)?.(); listening.delete(token); return commands.screenStop(token); },
    takeOver: (token) => commands.screenTakeOver(token),
    handBack: (token) => commands.screenHandBack(token),
    start: (bot) => request('display.start', { profile: bot }),
    notify: (text) => { kit.notify(text); },
    viewer: (holder, channel) => { if (!viewer) throw new Error('the viewer is not loaded'); return viewer(holder, channel); }
  });
}
