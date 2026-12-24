import { kit } from '@boopis/ui';
import type { Place, PlacesSource } from '../../data/places';
import { esc, said } from './rows';

const name = (p: Place): string => (p.kind === 'here' ? 'this computer without containers' : p.label);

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

function askMove(src: PlacesSource, from: Place, to: Place, n: number): () => void {
  const layer = kit.openOver({ name: 'hx-move-bots' }), close = layer.close;
  layer.draw(kit.wire(Object.assign(document.createElement('div'), { innerHTML: moveDialog(n, name(from), name(to)) }).firstElementChild as HTMLElement));
  layer.el.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    if (!(b.textContent ?? '').trim().startsWith('Move')) { close(); return; }
    kit.setBusy(b, true);
    src.moveBots(from.id, to.id).then(close, (err: unknown) => { kit.notify(said(err)); close(); });
  });
  return close;
}

export async function changeDefault(src: PlacesSource, id: string): Promise<void> {
  const before = src.list.get().find((p) => p.isDefault);
  const on = before ? await src.botsOn(before.id).catch((): readonly string[] => []) : [];
  await src.setDefault(id);
  const after = src.list.get().find((p) => p.isDefault);
  if (before && after && before.id !== after.id && on.length) askMove(src, before, after, on.length);
}
