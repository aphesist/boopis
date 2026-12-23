/* The setup pages' waits (boards O-P01b, O-P03c): the hello's line moved in place, and the page a chosen model waits on (the words the
   host reports are launch.ts's). setup.ts draws them; nothing here is estimated or staged. */
import { kit, labMark } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import type { SetupBridge, SetupProgress } from '../../host/setup-bridge';
import type { ProviderState } from '../../host/providers-bridge';
import { way as catalogueWay } from '../../data/providers';
import { allRows } from './model';
import { phraseInPlace, readyStatus, stagePhrase } from './launch';
export { percentOf, readyStatus, stagePhrase } from './launch';

/** the room a step lacked (`hx.setup.disk_full`), in the page's figure: what it needs, and what is free where the host could read it */
export function roomOf(step: { code?: string | null; space?: { needed_mb: number; free_mb?: number | null } | null }): { detail: string } | Record<string, never> {
  const s = step.code === 'hx.setup.disk_full' ? step.space : null, mb = (n: number): string => Math.round(n).toLocaleString('en') + ' MB';
  return s ? { detail: 'Needs about ' + mb(s.needed_mb) + (s.free_mb != null ? ', ' + mb(s.free_mb) + ' free' : '') } : {};
}
/** the wait once a model is chosen (O-P03c's way of drawing a wait): the speaker thinking, and one StatusLine, the model's mark breathing */
export function applyPage(title: string, name: string, face: ReturnType<typeof faceOf> | null): Omit<SetupPageOpts, 'windowParts'> {
  const model = face && 'model' in face.face ? face.face.model : null, phrase = 'Getting boopis ready to think with ' + name;
  return { title, lede: 'This page moves on by itself when it’s done.', markState: 'thinking', bodyHTML: '<div class="hx-fr__applying">' + kit.html.statusLine({ kind: model ? 'session' : 'system', phrase, ...(model ? { model } : {}), attrs: { 'data-fr-apply': '' } }) + '</div>' };
}
/** the hello's status moved in place to `p` (the bar drawn once per pass, R7); false when the line itself changes (the page draws it) */
export function movedInPlace(root: HTMLElement, p: SetupProgress): boolean {
  const st = readyStatus(p), line = root.querySelector('#k7-setup-working'), bar = root.querySelector<HTMLElement>('.k7-setup__status .k7-progress'), fig = root.querySelector('.k7-setup__figure');
  if (line && !bar && !('progress' in st) && line.hasAttribute('data-working')) return phraseInPlace(line, st.text);   /* a stage: its words, in place */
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
/** the model's wait hears the host's stages during the answer's advance, each moving its StatusLine's words in place; returns the stop */
export function stagesOnApply(bridge: SetupBridge, root: HTMLElement, name: () => string | null): Promise<() => void> {
  return bridge.onProgress((p) => { const n = name(), t = n === null ? null : stagePhrase(p, n); if (t) phraseInPlace(root.querySelector('[data-fr-apply]'), t); }).catch(() => () => undefined);
}
