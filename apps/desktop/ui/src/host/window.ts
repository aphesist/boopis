import { commands, events } from './bindings';
import type { WindowAction } from './bindings';
import { asHostError } from './bridge';

export type ControlsPref = 'auto' | 'close' | 'all';
export type ControlsLayout = 'close' | 'all' | 'mac';

export interface WindowInfo {
  platform: 'linux' | 'windows' | 'macos' | 'other';
  desktop: string | null;
  tiling: boolean;
  maximized: boolean;
  fullscreen: boolean;
}

export const CONTROLS_PREFS: readonly ControlsPref[] = ['auto', 'close', 'all'];
export const isControlsPref = (v: unknown): v is ControlsPref => typeof v === 'string' && (CONTROLS_PREFS as readonly string[]).includes(v);

export function resolveControls(pref: ControlsPref, info: Pick<WindowInfo, 'platform' | 'tiling'> | null): ControlsLayout {
  if (pref === 'close') return 'close';
  if (pref === 'auto' && info?.tiling) return 'close';
  return info?.platform === 'macos' ? 'mac' : 'all';
}

export interface WindowHost {
  info(): Promise<WindowInfo>;
  control(action: WindowAction): Promise<void>;
  onState(cb: (s: { maximized: boolean; fullscreen: boolean }) => void): Promise<() => void>;
}

export function tauriWindowHost(): WindowHost {
  return {
    async info() {
      try {
        const f = await commands.windowFacts();
        return { platform: f.detected.platform, desktop: f.detected.desktop, tiling: f.detected.kind === 'tiling', maximized: f.maximized, fullscreen: f.fullscreen };
      } catch (e) { throw asHostError(e); }
    },
    async control(action) { try { await commands.windowControl(action); } catch (e) { throw asHostError(e); } },
    onState: (cb) => events.windowStateEvent.listen((e) => { cb(e.payload); })
  };
}

export async function setWebviewZoom(factor: number): Promise<void> {
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().setZoom(factor);
  } catch (e) { throw asHostError(e); }
}
