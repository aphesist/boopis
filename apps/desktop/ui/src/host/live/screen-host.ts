/* A bot's live screen on the desktop host: the host's commands, a Tauri channel for what the watch says, and noVNC loaded when the
   first screen is watched. The logic is in screen.ts, which a test drives without any of these. */
import { Channel } from '@tauri-apps/api/core';
import type { ScreenSource } from '../../data/places';
import { commands } from '../bindings';
import type { Viewer, Wire } from './screen';
import { screenSource } from './screen';

/** `request` is the gateway client's: the engine's `display.start` is asked of the root's gateway for the bot's own profile */
export function liveScreen(request: (method: string, params: Record<string, unknown>) => Promise<unknown>): ScreenSource {
  let viewer: ((holder: HTMLElement, channel: import('./screen').Channel) => Viewer) | null = null;
  return screenSource({
    watch: async (bot, on) => {
      viewer = (await import('./screen-rfb')).novnc;
      const events = new Channel<Wire>();
      events.onmessage = on;
      return commands.screenWatch(bot, events);
    },
    send: (token, bytes) => commands.screenSend(token, bytes),
    stop: (token) => commands.screenStop(token),
    start: (bot) => request('display.start', { profile: bot }),
    viewer: (holder, channel) => { if (!viewer) throw new Error('the viewer is not loaded'); return viewer(holder, channel); }
  });
}
