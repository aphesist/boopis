/* The window's waits before the first view (board O-P01b's status line): what the hello says while the host gets boopis ready, from what
   the host reports, and the status page that stands from launch until the app's first view has painted, so no frame is ever empty. */
import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import type { SetupProgress } from '../../host/setup-bridge';
import type { WindowControls } from '../../host/window-controls';
import { on } from '../../core/bus';
import { asV7 } from '../session/s0';

/** "62%": how far the unpack has come, from the host's own figures; nothing is estimated */
export function percentOf(p: SetupProgress | null): string {
  const v = kit.progressValue(p); return v === null ? '' : String(Math.floor(v * 100)) + '%';   /* floored, as the bar's aria-valuenow */
}
/** the host's stage (a `setup-progress` whose step is not the runtime's, with no figure) in words, the one mapping every wait uses; `models`
    says the model's name where the wait has one (the model's own wait), else nothing new */
export function stagePhrase(p: SetupProgress, name = ''): string | null {
  if (p.step === 'restart') return 'Restarting boopis’s engine';
  if (p.step === 'update') return 'Updating boopis’s engine';
  if (p.step === 'verify') return 'Checking that boopis answers';
  return p.step === 'models' && name ? 'Getting boopis ready to think with ' + name : null;
}
let carried = 'Getting boopis ready';   /* the last line a wait without a figure said: a stage with no words of its own keeps it, never going back */
/** the hello's line (O-P01b): the pass over the engine the host reports, its figure and bar only while it moves; once the unpack is through
    the host makes that engine ready, then says its stages; never a bar standing full, never a bar for a stage, never a line going back */
export function readyStatus(p: SetupProgress | null): NonNullable<SetupPageOpts['status']> {
  if (!p) return { text: (carried = 'Getting boopis ready'), working: true };
  if (p.step !== 'runtime') return { text: (carried = stagePhrase(p) ?? carried), working: true };
  const v = kit.progressValue(p);
  if (v !== null && v >= 1 && p.phase === 'unpack') return { text: (carried = 'Starting boopis’s engine'), working: true };
  if (v === null || v >= 1) return { text: carried, working: true };
  return { text: p.phase === 'verify' ? 'Checking boopis’s engine' : 'Unpacking boopis’s engine', progress: p, caption: percentOf(p) };
}
/** a StatusLine's words changed in place (the shimmer's copy with them): the page is not drawn again */
export function phraseInPlace(line: Element | null, text: string): boolean {
  const ph = line?.querySelector('.k7-status__phrase'), glint = ph?.querySelector('.k7-shimmer__glint');
  if (!ph) return false;
  if (ph.firstChild?.nodeType === Node.TEXT_NODE) ph.firstChild.textContent = text; else ph.prepend(text);
  glint?.setAttribute('data-text', text);
  return true;
}
/** a launch whose first view is slow (the host's first look, an engine left by an earlier run started again, the app's link to it): after
    `ms` the status page stands, saying what the host reports, until `done()` (the first view has painted, or a page of its own covers it) */
export function launchWait(mount: HTMLElement, controls: WindowControls, ms = 300): { done: () => void; progress: (p: SetupProgress) => void } {
  let root: HTMLElement | null = null, detach = (): void => undefined, ended = false, now: SetupProgress | null = null;
  const draw = (): void => {
    if (!root || (now && now.step !== 'runtime' && !stagePhrase(now))) return;   /* a stage with no words of its own keeps the line */
    const st = now ? readyStatus(now) : { text: 'Waiting for boopis’s engine', working: true }, line = root.querySelector('#k7-setup-working'), bar = root.querySelector<HTMLElement>('.k7-progress'), was = line?.textContent;
    if (line && !bar && !('progress' in st) && line.hasAttribute('data-working') && phraseInPlace(line, st.text)) return;
    if (bar && 'progress' in st && was === st.text) { kit.setProgress(bar, now); const f = root.querySelector('.k7-setup__figure'); if (f) f.textContent = st.caption ?? ''; return; }
    detach();
    const stage = document.createElement('div'); stage.innerHTML = kit.html.setupPage({ title: 'Getting boopis ready', mark: 'top', ...(was ? {} : { enter: 'step' as const }), status: st, windowParts: { group: { 'data-win-group': '' }, min: { 'data-win': 'min' }, max: { 'data-win': 'max' }, close: { 'data-win': 'close' } } });
    kit.wire(stage); root.replaceChildren(...stage.childNodes);
    const group = root.querySelector<HTMLElement>('[data-win-group]'); if (group) detach = controls.attach(group);
  };
  /* a first-run page of the app's own ends it the moment it is in the window (a Hello drawn first is never put under it), and it is put
     first in the window, so no page that comes after it is ever under it, not even for a frame */
  const own = (): boolean => !!mount.querySelector(':scope > .hx-first-run:not([data-fr-launch])');
  const end = (): void => { if (ended) return; ended = true; clearTimeout(timer); seen?.disconnect(); detach(); root?.remove(); root = null; };
  const seen = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (own()) end(); }) : null;
  seen?.observe(mount, { childList: true });
  const timer = setTimeout(() => { if (ended || own()) { end(); return; } root = asV7(document.createElement('div')); root.className = 'hx-first-run'; root.setAttribute('data-fr-launch', ''); mount.prepend(root); draw(); }, ms);
  return {
    done: end,
    progress: (p) => { now = p; draw(); }
  };
}
/** the launch's wait comes down once the shell has drawn its first frame (`hx:ready`), a frame after it, so the view is under it painted */
export function untilFirstView(done: () => void): void {
  const off = on('hx:ready', () => { off(); requestAnimationFrame(() => { requestAnimationFrame(done); }); });
}
