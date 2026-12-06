/* The Session tab's stops for F8 and its count, one list (L-start-1): rows the list flags (`needs`, nothing loaded), and the open session if
   its held conversation has a part unanswered; in the sidebar's order (its sections, then the list's). */
import { data } from '../../data';
import { VIEW } from './conversation';
import { SECTIONS, sectionOf } from './sections';
import { setCounter } from './state';

const openWaits = (): boolean => !!VIEW.root && !!VIEW.current &&
  data().sessions.conversation(VIEW.current).snapshot().turns.some((t) => t.role === 'assistant' && ((!!t.blank && !t.blank.answer) || (t.forms ?? []).some((f) => !f.resolved)));
export function sessionStops(): string[] {
  const rows = data().sessions.list.get().filter((x) => !x.draft && (!!x.needs || (x.id === VIEW.current && openWaits())));
  return [...rows].sort((a, b) => SECTIONS.indexOf(sectionOf(a)) - SECTIONS.indexOf(sectionOf(b))).map((x) => x.id);
}
setCounter(() => sessionStops().length);

/** the open session's waiting parts as drawn, in F8's order: every hold (an approval, a permission's row), then each open blank, then each
    form card, document order within each */
export function sessionParts(): HTMLElement[] {
  const v = document.getElementById('hx-view-session');
  if (!v) return [];
  const all = <T extends Element>(s: string): T[] => [...v.querySelectorAll<T>(s)];
  const blanks = all('[data-kit~="AskCard"][data-blank][data-state="needs"]').map((c) => c.querySelector<HTMLElement>('button')).filter((b): b is HTMLElement => !!b);
  return [...all<HTMLElement>('[data-hold]'), ...blanks, ...all<HTMLElement>('hx-card [data-hx-attention]')];
}
