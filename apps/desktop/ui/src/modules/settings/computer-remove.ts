/* Settings › General › removing a server: one question first, in the app's pattern for a removal ("Remove …?", Keep it, Remove), since
   boopis takes off what it put there and brings home the bots it runs. The words are the lead's (spec, 15 December 2026). */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource } from '../../data/places';
import { esc, said } from './rows';

/** the question's markup: what is lost, and the bots that come back first */
export function removeDialog(p: Place, id = 'hx-remove-place'): string {
  const n = p.bots.length, gone = 'boopis takes off what it put there.';
  const text = n === 0 ? gone : (n === 1 ? 'Its bot comes back here first, and ' : 'Its ' + String(n) + ' bots come back here first, and ') + gone;
  return kit.html.dialog({
    title: 'Remove ' + p.label + '?', id, scrim: false, body: '<p class="k7-type-s">' + esc(text) + '</p>',
    actions: [{ label: 'Keep it', variant: 'ghost' }, { label: 'Remove', variant: 'danger' }]
  });
}

/** ask before removing `p`; "Remove" removes it (its bots come home first), anything else keeps it. `done` runs after a removal or a refusal. */
export function askRemove(src: PlacesSource, p: Place, done: () => void): () => void {
  const over = document.createElement('div');
  over.className = 'hx-remove-place';
  const close = (): void => { over.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  over.append(kit.wire(Object.assign(document.createElement('div'), { innerHTML: removeDialog(p) }).firstElementChild as HTMLElement));
  over.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-dialog-close]')) { close(); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.disabled) return;
    if ((b.textContent ?? '').trim() !== 'Remove') { close(); return; }
    b.disabled = true;
    src.remove(p.id, p.bots.length > 0).then((reached) => {
      if (!reached) kit.notify(p.label + ' was removed, but it couldn\'t be reached to undo boopis\'s changes.');
    }, (err: unknown) => { kit.notify(said(err)); }).finally(() => { close(); done(); });
  });
  document.addEventListener('keydown', key, true);
  (document.getElementById('hx-app') ?? document.body).append(over);
  requestAnimationFrame(() => { over.querySelector<HTMLElement>('.k7-dialog__foot .k7-btn:first-child')?.focus(); });
  return close;
}
