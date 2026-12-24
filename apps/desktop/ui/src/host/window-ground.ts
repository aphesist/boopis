import { commands } from './bindings';
import type { WindowTheme } from './bindings';
import { on } from '../core/bus';
import { logger } from '../core/log';
import { loadLook } from '../core/settings';
import { themeApi } from '../styles/theme';

const log = logger('window-ground');

export const windowThemeNow = (follow = loadLook().followSystem, scheme: 'dark' | 'light' = themeApi.scheme()): WindowTheme => (follow ? 'system' : scheme);

export interface GroundHost { get: () => Promise<{ window_theme?: WindowTheme }>; set: (window_theme: WindowTheme) => Promise<void> }
const real: GroundHost = {
  get: () => commands.appSettingsGet(),
  set: async (window_theme) => { const s = await commands.appSettingsGet(); await commands.appSettingsSet({ ...s, window_theme }); }
};

export function groundWriter(host: GroundHost = real, now: () => WindowTheme = windowThemeNow): () => Promise<void> {
  let saved: WindowTheme | null = null, chain: Promise<void> = Promise.resolve();
  return () => {
    chain = chain.then(async () => {
      const want = now();
      if (want === saved) return;
      try {
        if (saved === null && ((await host.get()).window_theme ?? 'dark') === want) { saved = want; return; }
        await host.set(want);
        saved = want;
      } catch (e) { log.warn('the window ground was not saved', e); }
    });
    return chain;
  };
}

export function keepWindowGround(): void {
  const write = groundWriter();
  void write();
  on('hx:theme', () => { void write(); });
  on('hx:look', () => { void write(); });
}
