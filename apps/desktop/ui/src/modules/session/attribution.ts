import { kit, modelMark } from '@boopis/ui';
import { el } from '../../core/dom';

export const UNKNOWN_MODEL = 'Model unknown';
export const UNGOVERNED_TIP = 'Sent to one model with @, without governance.';

export const answeredModel = (model: string): string => modelMark.last(model);
const said = (m: string): string => modelMark.called(m) || m;

export function dividerRow(from: string, to: string): HTMLElement {
  const line = kit.systemLine({ variant: 'info', icon: 'spark', text: said(from) + ' → ' + said(to), attrs: { 'aria-label': 'The answering model changed from ' + said(from) + ' to ' + said(to) } });
  return el('div', { class: 'ss-divider' }, line);
}

function saidAlready(turn: HTMLElement): boolean {
  for (let n = turn.previousElementSibling; n; n = n.previousElementSibling) {
    if (n.matches('[data-line-what="model"]')) return true;
    if (n.matches('[data-hx-turn][data-answered]')) return false;
  }
  return false;
}
export function syncDividers(col: HTMLElement): void {
  col.querySelectorAll('.ss-divider').forEach((d) => { d.remove(); });
  let last = '';
  for (const t of col.querySelectorAll<HTMLElement>('[data-hx-turn][data-answered]')) {
    const now = t.dataset['answered'] ?? '';
    if (!now) continue;
    if (last && !modelMark.same(last, now) && !saidAlready(t)) t.before(dividerRow(last, now));
    last = now;
  }
}
