/* The Session tab's stops for F8 and its count, one list (L-start-1): rows the list flags (`needs`, nothing loaded), and the open session if
   its view shows a part unanswered; in the sidebar's order (its sections, then the list's). */
import { waitingParts } from '../../core/dom';
import { data } from '../../data';
import { VIEW } from './conversation';
import { SECTIONS, sectionOf } from './sections';
import { setCounter } from './state';

/* the open session's unanswered parts are read from what the view drew, never from the provider: a read there can resume the session */
const openWaits = (): boolean => !!VIEW.root && !!VIEW.current && sessionParts().length > 0;
export function sessionStops(): string[] {
  const rows = data().sessions.list.get().filter((x) => !x.draft && (!!x.needs || (x.id === VIEW.current && openWaits())));
  return [...rows].sort((a, b) => SECTIONS.indexOf(sectionOf(a)) - SECTIONS.indexOf(sectionOf(b))).map((x) => x.id);
}
setCounter(() => sessionStops().length);

/** the open session's waiting parts as drawn, in F8's order (core/dom.ts `waitingParts`) */
export function sessionParts(): HTMLElement[] {
  const v = document.getElementById('hx-view-session');
  return v ? waitingParts(v, true) : [];
}
