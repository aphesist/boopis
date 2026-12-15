/* The setup pages' waits (boards O-P01b, O-P03c): what the hello says while the host gets boopis ready, from what the host reports, and
   the page a chosen model waits on. setup.ts draws them; nothing here is estimated or staged. */
import { kit, labMark } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import type { SetupProgress } from '../../host/setup-bridge';
import type { ProviderState } from '../../host/providers-bridge';
import { way as catalogueWay } from '../../data/providers';
import { allRows } from './model';
import { asV7 } from '../session/s0';
import type { WindowControls } from '../../host/window-controls';

/** "62%": how far the unpack has come, from the host's own figures; nothing is estimated */
export function percentOf(p: SetupProgress | null): string {
  const v = kit.progressValue(p); return v === null ? '' : String(Math.floor(v * 100)) + '%';   /* floored, as the bar's aria-valuenow */
}
/** the hello's line (O-P01b): the pass over the engine the host reports, its figure and bar only while it moves; once the unpack is through
    the host makes that engine ready (it reports that by no figure), else only that boopis gets ready: never a bar standing full */
export function readyStatus(p: SetupProgress | null): NonNullable<SetupPageOpts['status']> {
  const v = kit.progressValue(p);
  if (p && v !== null && v >= 1 && p.phase === 'unpack') return { text: 'Starting boopis’s engine' };
  if (!p || v === null || v >= 1) return { text: 'Getting boopis ready' };
  return { text: p.phase === 'verify' ? 'Checking boopis’s engine' : 'Unpacking boopis’s engine', progress: p, caption: percentOf(p) };
}
/** the wait once a model is chosen, drawn as O-P03c draws a wait: the speaker thinking, the model's card with one line, no button */
export function applyPage(title: string, name: string, face: ReturnType<typeof faceOf> | null): Omit<SetupPageOpts, 'windowParts'> {
  return {
    title, lede: 'This page moves on by itself when it’s done.', markState: 'thinking',
    bodyHTML: kit.html.askCard({ variant: 'form', state: 'asked', ask: 'Getting boopis ready to think with ' + name + '.', who: face?.name ?? name.charAt(0).toUpperCase() + name.slice(1), ...(face?.face ?? { lead: '' }), word: { text: 'setting up' }, attrs: { 'data-fr-apply': '' } })
  };
}
/** the hello's status moved in place to `p` (the bar drawn once per pass, R7); false when the line itself changes (the page draws it) */
export function movedInPlace(root: HTMLElement, p: SetupProgress): boolean {
  const st = readyStatus(p), line = root.querySelector('.k7-setup__working'), bar = root.querySelector<HTMLElement>('.k7-setup__status .k7-progress'), fig = root.querySelector('.k7-setup__figure');
  if (!line || line.textContent !== st.text || !!bar !== ('progress' in st)) return false;
  if (bar) kit.setProgress(bar, p);
  if (fig) fig.textContent = st.caption ?? '';
  root.querySelector('.k7-setup')?.removeAttribute('data-enter');   /* a reporting wait has entered */
  return true;
}
/** a way as a card names it (O-P03c): its name, and its lab's model mark, else the lab's own mark */
export function faceOf(way: string, states: ReadonlyMap<string, ProviderState>): { name: string; face: { model: string } | { lead: string } } {
  const cat = catalogueWay(way);
  const name = cat ? (allRows(states).find((r) => r.way === way)?.name.replace(/^Sign in with /, '') ?? cat.entry.label) : way;
  const mark = cat ? ({ anthropic: 'claude-sonnet', openai: 'gpt-5', google: 'gemini-pro', xai: 'grok-4' } as Record<string, string>)[cat.entry.id] : undefined;
  return { name, face: mark ? { model: mark } : { lead: cat ? labMark(cat.entry.id, { size: 20 }) : '' } };
}
/** a launch whose first look at the host takes past `ms` (an engine an earlier run left, started again) shows the status page meanwhile,
    in the same designed way; returns what takes it away */
export function launchWait(mount: HTMLElement, controls: WindowControls, ms = 1000): () => void {
  let root: HTMLElement | null = null, detach = (): void => undefined;
  const timer = setTimeout(() => {
    root = asV7(document.createElement('div')); root.className = 'hx-first-run'; root.setAttribute('data-fr-launch', '');
    root.innerHTML = kit.html.setupPage({ title: 'Getting boopis ready', mark: 'top', enter: 'step', status: { text: 'Waiting for boopis’s engine' }, windowParts: { group: { 'data-win-group': '' }, min: { 'data-win': 'min' }, max: { 'data-win': 'max' }, close: { 'data-win': 'close' } } });
    kit.wire(root); mount.append(root);
    const group = root.querySelector<HTMLElement>('[data-win-group]'); if (group) detach = controls.attach(group);
  }, ms);
  return () => { clearTimeout(timer); detach(); root?.remove(); };
}
