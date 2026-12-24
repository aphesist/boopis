import { cap1 } from '../../core/dom';
import { kit, markHTML, modelMark } from '@boopis/ui';
import { data } from '../../data';
import { later } from '../chat/compose';
import { DEFAULT_CAREFUL } from '../../data';
import type { Avail, CarefulStep } from '../../data';

const limitOf = (a: Avail | undefined): string | null => (a?.ok ? a.limit ?? null : null);
import type { LaunchView } from './s0';
import { openCarefulMenu, say, v7Attrs } from './s0';

const controls = () => data().sessionControls;
const base = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

const EFFORT_TICKS: Readonly<Record<string, number>> = { minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5, max: 5 };
export function launchView(): LaunchView {
  const c = controls();
  const l = c?.launch.get(), caps = c?.capabilities.get();
  const g = data().details.governance.get();
  const choices = data().details.choices.get(), model = g.smart || (!g.model && choices.some((c) => c.tier !== undefined)) ? 'Smart' : g.model;
  const waiting = data().sessions.list.get().filter((s) => s.needs).map((s) => ({ id: s.id, title: s.title, sub: [s.project, s.branch].filter(Boolean).join(', '), word: s.needs === 'approval' ? 'Approval' : 'Question', model: s.model ?? null }));
  return {
    folder: l?.folder ? base(l.folder) : null,
    model: choices.length && model ? model : null,
    effort: caps?.launch.efforts.length ? (l?.effort ? cap1(l.effort) : 'Default') : null,
    effortTicks: l?.effort ? EFFORT_TICKS[l.effort.toLowerCase()] ?? 3 : 3,
    careful: l?.careful ?? 'auto_edits',
    fellBack: l?.fellBack ?? false,
    limit: limitOf(caps?.launch.careful[l?.careful ?? 'auto_edits']),
    recommend: caps?.launch.careful[DEFAULT_CAREFUL].ok ?? true,
    ...(later('worktree') ? { worktree: true } : {}),
    waiting
  };
}

export function openCarefulFor(anchor: HTMLElement, place: 'above' | 'below'): void {
  const c = controls();
  if (!c) return;
  const caps = c.capabilities.get();
  const started = caps.session.changeModel.ok;
  openCarefulMenu(anchor, {
    current: c.launch.get().careful, avail: started ? caps.session.changeCareful : caps.launch.careful, place,
    onPick: (step: CarefulStep) => { void c.setCareful(step).then((why) => { if (why) say(why); }); }
  });
}

export const SMART = '__smart';
export function openModel(anchor: HTMLElement): void {
  const d = data().details, g = d.governance.get();
  const now = g.smart || !g.model ? SMART : g.model;
  const entries = [{ label: 'Automatic', meaning: 'Smart picks a model for each message', value: SMART, icon: 'spark', chosen: now === SMART },
    ...d.choices.get().map((c) => ({ label: modelMark.short(c.model) || c.model, value: c.value, leadHTML: markHTML(c.value, { size: 16, label: false }), meaning: c.providerName, chosen: now !== SMART && modelMark.same(c.value, now) }))];
  kit.openMenu(anchor, { label: 'Model', variant: 'options', entries, place: 'below', align: 'center', attrs: v7Attrs(), onSelect: (v) => { const why = d.setGovernance(v === SMART ? { smart: true } : { smart: false, model: v }); if (why) say(why); } });
}

export function openEffort(anchor: HTMLElement): void {
  const c = controls();
  if (!c) return;
  const now = c.launch.get().effort;
  const entries = [{ label: 'Default', value: '', ...(now === null ? { icon: 'check' } : {}) }, ...c.capabilities.get().launch.efforts.map((e) => ({ label: cap1(e), value: e, ...(now === e ? { icon: 'check' } : {}) }))];
  kit.openMenu(anchor, { label: 'Effort', entries, place: 'below', align: 'center', attrs: v7Attrs(), onSelect: (v) => { const why = c.setLaunch({ effort: v || null }); if (why) say(why); } });
}

export async function openFolder(): Promise<boolean> {
  const c = controls();
  if (!c) return false;
  if (!c.pickFolder) { say('Choosing a folder needs the desktop app.'); return false; }
  const folder = await c.pickFolder();
  if (!folder) return false;
  const why = c.setLaunch({ folder });
  if (why) say(why);
  return !why;
}
