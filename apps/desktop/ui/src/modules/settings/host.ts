/* What Settings reaches outside the data provider: the desktop app's host for the parts that exist only there (the window controls'
   detection, the Local API, Diagnostics, the providers and connectors views), as one seam. The real one asks Tauri; the lab and the
   tests replace parts of it (`setSettingsHost`), so every page and state can be drawn without a host. */
import { keptLines } from '../../core/kept';
import { inTauri } from '../../host/bridge';
import { tauriLocalApiBridge } from '../../host/local-api';
import type { LocalApiBridge } from '../../host/local-api';
import { interactionOn, lastInteraction, onInteractionDone, startInteractionProbe, stopInteractionProbe } from '../../host/interaction-frames';
import type { InteractionFrames } from '../../host/interaction-frames';

export interface DiagnosticsHost {
  /** the renderer report as text to copy (the frames measured, when they were) */
  report(withFrames: boolean): Promise<string>;
  /** measure frames for `ms`; the words to show */
  measure(ms: number): Promise<string>;
  /** WebKitGTK's own GPU page */
  gpuPage(): Promise<void>;
  /** the GPU choice and what runs now, in plain lines */
  gpu(): Promise<{ policy: 'auto' | 'integrated' | 'dedicated'; lines: (chosen: 'auto' | 'integrated' | 'dedicated') => string[]; restart: (chosen: 'auto' | 'integrated' | 'dedicated') => boolean }>;
  setGpu(policy: 'auto' | 'integrated' | 'dedicated'): Promise<void>;
  restart(): Promise<void>;
  /** the renderer in plain words, or null when the host cannot say */
  renderer(): Promise<{ label: string; note: string | null; policy: string } | null>;
  /** measuring the last interaction's frames: on or off (off at start), the last result, a call when one ends (returns how to stop) */
  interaction(): { on: () => boolean; set: (on: boolean) => void; last: () => InteractionFrames | null; onDone: (fn: () => void) => () => void };
}

export interface SettingsHost {
  /** the desktop app (its host can be asked) */
  desktop: () => boolean;
  localApi: () => LocalApiBridge | null;
  diagnostics: () => DiagnosticsHost | null;
  /** where keys are kept (ADR-0068): the OS keychain, or the encrypted file on Linux with no keychain; null outside the app */
  keyStore: () => Promise<'keychain' | 'file' | null>;
}

async function realDiagnostics(): Promise<DiagnosticsHost> {
  const m = await import('../../host/renderer');
  let frames: import('../../host/renderer').FrameStats | null = null;
  return {
    async report(withFrames) {
      const kept = keptLines();
      return m.reportText(await m.loadReport(), m.displayFacts(), withFrames ? frames : null) + (kept.length ? '\n\napp\n' + kept.map((l) => '  ' + l).join('\n') : '');
    },
    async measure(ms) {
      const rate = m.hz((await m.loadReport().catch(() => null))?.frame_rate.refresh_millihertz);
      frames = await m.measureFrames(ms);
      return m.describeFrames(frames, rate);
    },
    gpuPage: () => m.openGpuPage(),
    async gpu() {
      const [{ policy }, report] = await Promise.all([m.loadGpuChoice(), m.loadReport()]);
      const g = report.gpu;
      return {
        policy,
        lines: (chosen) => {
          const pending = chosen !== g.policy && g.policy_source !== 'environment';
          const lines: string[] = [g.policy_source === 'environment' ? `BOOPIS_GPU (${m.gpuLabel(g.policy)}) overrides this.` : pending ? 'Applies after a restart.' : g.restart_advice ? `Restart to switch to the ${g.restart_advice === 'to_dedicated' ? 'dedicated' : 'integrated'} GPU.` : g.set.length ? 'Running on the dedicated GPU.' : 'Running on the system’s default GPU.'];
          if (g.warning === 'may_crash_on_wayland') lines.push('The dedicated GPU may show a blank window here.');
          return lines;
        },
        restart: (chosen) => (chosen !== g.policy && g.policy_source !== 'environment') || !!g.restart_advice
      };
    },
    async setGpu(policy) { const { settings } = await m.loadGpuChoice(); await m.saveGpuChoice(settings, policy); },
    restart: () => m.restartApp(),
    renderer: async () => { try { return m.rendererWords(await m.loadReport()); } catch { return null; } },
    interaction: () => ({ on: interactionOn, set: (on) => { if (on) startInteractionProbe(); else stopInteractionProbe(); }, last: lastInteraction, onDone: onInteractionDone })
  };
}

let diag: Promise<DiagnosticsHost> | null = null;
const real: SettingsHost = {
  desktop: inTauri,
  localApi: () => null,
  diagnostics: () => null,
  keyStore: async () => {
    if (!inTauri()) return null;
    const { commands } = await import('../../host/bindings');
    const kind = await commands.secretStoreKind();
    return kind === 'file' ? 'file' : kind === 'keychain' ? 'keychain' : null;
  }
};
/** the host as Settings uses it; the desktop app's parts are made once, on first use */
export const settingsHost: SettingsHost = { ...real };
export async function diagnosticsHost(): Promise<DiagnosticsHost | null> {
  const given = settingsHost.diagnostics();
  if (given) return given;
  if (!settingsHost.desktop() || settingsHost.diagnostics !== real.diagnostics) return null;
  diag ??= realDiagnostics();
  return diag;
}
export async function localApiHost(): Promise<LocalApiBridge | null> {
  const given = settingsHost.localApi();
  if (given) return given;
  if (!settingsHost.desktop() || settingsHost.localApi !== real.localApi) return null;
  return tauriLocalApiBridge();
}
/** the lab and the tests: replace parts of the host (and `resetSettingsHost` after) */
export function setSettingsHost(parts: Partial<SettingsHost>): void { Object.assign(settingsHost, parts); }
export function resetSettingsHost(): void { Object.assign(settingsHost, real); diag = null; }
