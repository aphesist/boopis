import { waitingParts } from '../../core/dom';
import { data } from '../../data';
import { VIEW } from './conversation';
import { SECTIONS, sectionOf } from './sections';
import { setCounter } from './state';

const openWaits = (): boolean => !!VIEW.root && !!VIEW.current && sessionParts().length > 0;
export function sessionStops(): string[] {
  const rows = data().sessions.list.get().filter((x) => !x.draft && (!!x.needs || (x.id === VIEW.current && openWaits())));
  return [...rows].sort((a, b) => SECTIONS.indexOf(sectionOf(a)) - SECTIONS.indexOf(sectionOf(b))).map((x) => x.id);
}
setCounter(() => sessionStops().length);

export function sessionParts(): HTMLElement[] {
  const v = document.getElementById('hx-view-session');
  return v ? waitingParts(v, true) : [];
}
