import { engineDetails } from './errors';
import { commands } from './bindings';
import { kit, orbState } from '@boopis/ui';
import type { AppSettings, GpuPolicy, RendererReport } from './bindings';
import { asHostError } from './bridge';
import { currentPlan, planLines } from './free-tier';
import type { PlanView } from './free-tier';
import { summarizeFrames } from './frame-stats';
import type { FrameStats } from './frame-stats';

export interface DisplayFacts { devicePixelRatio: number; innerWidth: number; innerHeight: number; userAgent: string; glRenderer?: string | null; glVendor?: string | null; orbs?: string; motion?: string }

export function glInfo(): { renderer: string | null; vendor: string | null } {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return { renderer: null, vendor: null };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const get = (p: number | undefined, fallback: number): string | null => { const v: unknown = gl.getParameter(p ?? fallback); return typeof v === 'string' && v ? v : null; };
    const info = { renderer: get(ext?.UNMASKED_RENDERER_WEBGL, gl.RENDERER), vendor: get(ext?.UNMASKED_VENDOR_WEBGL, gl.VENDOR) };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return info;
  } catch { return { renderer: null, vendor: null }; }
}

export const displayFacts = (): DisplayFacts => {
  const gl = glInfo(), motion = kit.motionInUse();
  return { devicePixelRatio: window.devicePixelRatio, innerWidth: window.innerWidth, innerHeight: window.innerHeight, userAgent: navigator.userAgent, glRenderer: gl.renderer, glVendor: gl.vendor, orbs: orbState.mode + (orbState.why ? ` (${orbState.why})` : ''), motion: `${motion.moves} (${motion.why})` };
};

export { summarizeFrames } from './frame-stats';
export type { FrameStats } from './frame-stats';
export function hz(millihertz: number | null | undefined): number | null {
  return millihertz && millihertz > 0 ? Math.round(millihertz / 100) / 10 : null;
}
export function describeFrames(f: FrameStats, displayHz?: number | null): string {
  const fps = Math.round(f.fps);
  return `${displayHz ? `${fps} of ${displayHz}` : String(fps)} fps, p99 ${f.p99} ms`;
}
export function measureFrames(ms = 5000): Promise<FrameStats> {
  return new Promise((done) => {
    const deltas: number[] = []; let last = 0; const t0 = performance.now();
    const tick = (t: number): void => {
      if (last) deltas.push(t - last);
      last = t;
      if (t - t0 < ms) requestAnimationFrame(tick); else done(summarizeFrames(deltas));
    };
    requestAnimationFrame(tick);
  });
}

const GPU_LABELS: Record<GpuPolicy, string> = { auto: 'Automatic', integrated: 'Integrated', dedicated: 'Dedicated' };
export const gpuLabel = (p: GpuPolicy): string => GPU_LABELS[p];

export function errorLines(host: readonly { code: string; detail: string; at: number | null }[], ui: readonly { code: string; detail: string; at: number }[]): string[] {
  const all = [...host.map((e) => ({ ...e, at: (e.at ?? 0) * 1000 })), ...ui].sort((a, b) => a.at - b.at);
  if (!all.length) return ['errors behind the messages shown: none this run'];
  return ['errors behind the messages shown (the raw words, kept here only):', ...all.map((e) => `  ${new Date(e.at).toISOString()}  ${e.code}  ${e.detail}`)];
}

type Health = NonNullable<RendererReport['health']>;
type Run = Health['this_run'];
const when = (secs: number): string => new Date(secs * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
function runLines(label: string, r: Run): string[] {
  const head = `${label}: boopis ${r.version}, started ${when(r.started)}; ${r.recoveries} ${r.recoveries === 1 ? 'recovery' : 'recoveries'}; longest page stall ${r.longest_stall_ms} ms; outbox peak ${r.outbox_peak} frames`;
  const beat = r.last_heartbeat != null ? [`  last page heartbeat ${when(r.last_heartbeat)} (${r.last_visible === false ? 'hidden' : r.last_visible ? 'visible' : 'visibility unknown'})`] : [];
  const events = r.events.map((e) => `  ${when(e.at)}  ${e.kind}${e.detail ? ` (${e.detail})` : ''}${e.value != null ? ` ${e.value}` : ''}`);
  return [head, ...beat, ...(events.length ? events : ['  no web view events'])];
}
export function healthLines(h: RendererReport['health']): string[] {
  if (!h) return [];
  return [
    `window watchdog: ${h.watching ? 'watching the web process' : 'not watching (no web view signals here)'}`,
    ...runLines('this run', h.this_run),
    ...(h.last_run ? runLines('last run', h.last_run) : ['last run: no record'])
  ];
}

export type Report = RendererReport & { plan?: PlanView | null };
export function reportText(r: Report, d: DisplayFacts, f?: FrameStats | null): string {
  const gpus = r.gpus.length
    ? r.gpus.map((g) => `  ${g.card}  vendor ${g.vendor}  driver ${g.driver ?? 'none'}${g.boot_display ? '  (boot display)' : ''}`)
    : ['  none found in /sys/class/drm'];
  const set = r.set.length ? r.set.map(([k, v]) => `${k}=${v}`).join(' ') : 'nothing';
  const env = r.environment.length ? r.environment.map(([k, v]) => `  ${k}=${v}`) : ['  none set'];
  const w = r.webkit, fr = r.frame_rate, g = r.gpu;
  const rate = hz(fr.refresh_millihertz);
  const pref = fr.preference_off == null ? `unknown${fr.refusal ? ` (${fr.refusal})` : ''}` : fr.preference_off ? 'off (WebKit may run at the display rate)' : `on (WebKit keeps near 60 fps${fr.refusal ? `; ${fr.refusal}` : ''})`;
  const gset = g.set.length ? g.set.map(([k, v]) => `${k}=${v}`).join(' ') + (g.env_source ? ` (${g.env_source})` : '') : 'nothing';
  return [
    'boopis renderer report',
    `WebKitGTK: ${w.version ?? 'unknown'}, ${w.origin === 'bundled' ? 'bundled (AppImage)' : w.origin === 'system' ? 'the system\'s' : 'origin unknown'}${w.library ? ` (${w.library})` : ''}`,
    `session: ${r.session}${r.hyprland ? ' (Hyprland)' : ''}`,
    `page: ${d.innerWidth}x${d.innerHeight} CSS px at devicePixelRatio ${d.devicePixelRatio} (${Math.round(d.innerWidth * d.devicePixelRatio)}x${Math.round(d.innerHeight * d.devicePixelRatio)} buffer px)`,
    `display refresh (GDK): ${rate ? `${rate} Hz` : 'unknown'}${fr.monitor ? ` (${fr.monitor})` : ''}`,
    `60 fps preference (BOOPIS_FPS=${fr.policy}): ${pref}${fr.rule ? `; rule ${fr.rule}` : ''}`,
    `power profile: ${fr.power_profile}${fr.platform_profile ? ` (platform_profile ${fr.platform_profile})` : ''}${fr.power_profile === 'power_saver' ? '; WebKit halves its frame rate in power-saver' : ''}`,
    'GPUs:', ...gpus,
    `GPU choice (BOOPIS_GPU, from ${g.policy_source}): ${g.policy}; rule ${g.rule}; set by the host: ${gset}`,
    `GPU display: ${g.display_gpu ?? 'unknown'}; dedicated: ${g.dedicated_gpu ?? 'none'}; power source: ${g.power}`,
    `GL renderer in the page: ${d.glRenderer ?? 'not available'}${d.glVendor ? ` (vendor ${d.glVendor})` : ''}`,
    ...(g.warning === 'may_crash_on_wayland' ? ['warning: the dedicated GPU on Wayland with a WebKitGTK before 2.54.2 may crash or stay blank (the explicit-sync bug)'] : []),
    ...(g.restart_advice ? [`restart would switch to the ${g.restart_advice === 'to_dedicated' ? 'dedicated' : 'integrated'} GPU (the power source changed)`] : []),
    `renderer policy (BOOPIS_RENDERER): ${r.policy}`,
    `renderer rule: ${r.rule}`,
    `set by the host: ${set}`,
    ...(r.note ? [`note: ${r.note}`] : []),
    'environment now:', ...env,
    ...(d.motion ? [`motion (BOOPIS_MOTION=full|dip|none forces it): ${d.motion}`] : []),
    ...(d.orbs ? [`orbs draw in: ${d.orbs}`] : []),
    `user agent: ${d.userAgent}`,
    'choices: ' + r.choices.map(([k, v]) => `${k} = ${v}`).join('; '),
    ...(r.plan ? planLines(r.plan) : []),
    ...healthLines(r.health),
    ...(f ? [`frames over ${f.seconds} s: ${describeFrames(f, rate)} (p50 ${f.p50} ms, p95 ${f.p95} ms, max ${f.max} ms, ${f.over33} over 33 ms, ${f.frames} frames)`] : []),
    ...errorLines(r.errors ?? [], engineDetails())
  ].join('\n');
}

const switchOn = (r: RendererReport, name: string): boolean => r.environment.some(([k, v]) => k === name && v !== '' && v !== '0');
export function rendererWords(r: RendererReport): { label: string; note: string | null; policy: string } {
  const label = switchOn(r, 'WEBKIT_DISABLE_COMPOSITING_MODE') ? 'Compositing off, the CPU paints'
    : switchOn(r, 'WEBKIT_DISABLE_DMABUF_RENDERER') ? 'DMABUF off, the CPU paints'
    : switchOn(r, 'WEBKIT_DMABUF_RENDERER_FORCE_SHM') ? 'DMABUF off, shared memory'
    : switchOn(r, '__NV_DISABLE_EXPLICIT_SYNC') ? 'WebKit default, explicit sync off'
    : 'WebKit default';
  return { label, note: r.note ?? null, policy: r.policy };
}

export async function loadReport(): Promise<Report> {
  let report: RendererReport;
  try { report = await commands.rendererReport(); } catch (e) { throw asHostError(e); }
  return { ...report, plan: await currentPlan() };
}
export async function openGpuPage(): Promise<void> {
  try { await commands.rendererOpenGpuPage(); } catch (e) { throw asHostError(e); }
}

export async function loadGpuChoice(): Promise<{ settings: AppSettings; policy: GpuPolicy }> {
  try { const settings = await commands.appSettingsGet(); return { settings, policy: settings.gpu ?? 'auto' }; } catch (e) { throw asHostError(e); }
}
export async function saveGpuChoice(settings: AppSettings, policy: GpuPolicy): Promise<void> {
  try { await commands.appSettingsSet({ ...settings, gpu: policy }); } catch (e) { throw asHostError(e); }
}
export async function restartApp(): Promise<void> {
  try { await commands.appRestart(); } catch (e) { throw asHostError(e); }
}
