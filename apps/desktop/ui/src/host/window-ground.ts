/* The window's ground at the next launch (QA G6). Before the page paints, the host paints the window itself, and it can only know
   the app's own theme (dark by default, or the one the person chose, or the system's with "Follow system") if the page tells it:
   the page's copy of the choice is in its own storage, which the host cannot read. This writes the choice to the host's settings
   (`window_theme`) at start and whenever the theme or "Follow system" changes; the host reads it at launch and paints that ground. */
import { commands } from './bindings';
import type { WindowTheme } from './bindings';
import { on } from '../core/bus';
import { logger } from '../core/log';
import { loadLook } from '../core/settings';
import { themeApi } from '../styles/theme';

const log = logger('window-ground');

/** the choice as the host keeps it: the system's when the app follows it, else the theme in force */
export const windowThemeNow = (follow = loadLook().followSystem, scheme: 'dark' | 'light' = themeApi.scheme()): WindowTheme => (follow ? 'system' : scheme);

export interface GroundHost { get: () => Promise<{ window_theme?: WindowTheme }>; set: (window_theme: WindowTheme) => Promise<void> }
const real: GroundHost = {
  get: () => commands.appSettingsGet(),
  /* read again just before the write: the settings hold the GPU choice and others that another page may have changed meanwhile */
  set: async (window_theme) => { const s = await commands.appSettingsGet(); await commands.appSettingsSet({ ...s, window_theme }); }
};

/** one writer: the host's setting is written only when it differs, and a change that comes while a write runs follows it */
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

/** keep the host's copy of the theme current for as long as the page lives */
export function keepWindowGround(): void {
  const write = groundWriter();
  void write();
  on('hx:theme', () => { void write(); });
  on('hx:look', () => { void write(); });
}
