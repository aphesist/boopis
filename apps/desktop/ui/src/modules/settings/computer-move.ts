/* Settings › General › a change of where bots work (stories v7/bots-computer-setup 9a): when bots work on the place it leaves, one question,
   once: move them too, or keep them. The words are the lead's (owner delegated, 14 Dec 2026). */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource } from '../../data/places';
import { esc, said } from './rows';

/** a place in a sentence: its name; the one without containers in lower case, as a phrase */
const name = (p: Place): string => (p.kind === 'here' ? 'this computer without containers' : p.label);

/** the question's dialog markup; `n` bots work on `from` */
export function moveDialog(n: number, from: string, to: string, id = 'hx-move'): string {
  const one = n === 1;
  const text = one
    ? '1 bot works on ' + from + '. Move it to ' + to + '? It switches at its next conversation.'
    : n + ' bots work on ' + from + '. Move them to ' + to + '? They switch at their next conversation.';
  return kit.html.dialog({
    title: 'Move your bots too?', id, scrim: false, body: '<p class="k7-type-s">' + esc(text) + '</p>',
    actions: [{ label: one ? 'Keep it' : 'Keep them', variant: 'ghost' }, { label: one ? 'Move it' : 'Move them', variant: 'primary' }]
  });
}

/** open the question over the app; "Move them" moves the bots from their next conversation, anything else keeps them. Returns how to close it. */
function askMove(src: PlacesSource, from: Place, to: Place, n: number): () => void {
  const over = document.createElement('div');
  over.className = 'hx-move-bots';
  const close = (): void => { over.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  over.append(kit.wire(Object.assign(document.createElement('div'), { innerHTML: moveDialog(n, name(from), name(to)) }).firstElementChild as HTMLElement));
  over.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-dialog-close]')) { close(); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.disabled) return;
    if (!(b.textContent ?? '').trim().startsWith('Move')) { close(); return; }
    b.disabled = true;
    src.moveBots(from.id, to.id).then(close, (err: unknown) => { kit.notify(said(err)); close(); });
  });
  document.addEventListener('keydown', key, true);
  (document.getElementById('hx-app') ?? document.body).append(over);
  requestAnimationFrame(() => { over.querySelector<HTMLElement>('.k7-dialog__foot .k7-btn:last-child')?.focus(); });
  return close;
}

/** make `id` where new bots work; when bots work on the place that was the default, ask once whether they move too */
export async function changeDefault(src: PlacesSource, id: string): Promise<void> {
  const before = src.list.get().find((p) => p.isDefault);
  const on = before ? await src.botsOn(before.id).catch((): readonly string[] => []) : [];
  await src.setDefault(id);
  const after = src.list.get().find((p) => p.isDefault);
  if (before && after && before.id !== after.id && on.length) askMove(src, before, after, on.length);
}
