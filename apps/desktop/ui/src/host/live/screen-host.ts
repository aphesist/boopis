/* A bot's live screen on the desktop host: the host's commands, a Tauri channel for what the watch says, and noVNC loaded when the
   first screen is watched. The logic is in screen.ts, which a test drives without any of these. */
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

/** `request` is the gateway client's: the engine's `display.start` is asked of the root's gateway for the bot's own profile */
export function liveScreen(request: (method: string, params: Record<string, unknown>) => Promise<unknown>, linkTo?: (bot: string) => Promise<GatewayClient>): ScreenSource {
  /* while a bot's screen is watched, its own link listens for the calls the plugin holds for the person, to let them go at "I'm done" */
  const listening = new Map<string, () => void>();
  const live = new Set<string>();
  const log = logger('screen-host');
  /* a take over that ended with its window: held calls of the bot are let go, asked again once if the engine was not there yet */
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
