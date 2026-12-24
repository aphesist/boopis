import { hhmm } from '../../core/dom';
import { logger } from '../../core/log';
import { kit } from '@boopis/ui';
import type { ModLogLine, ModPlaced, ModTree } from '../../data';
import { surface } from './surfaces';
import { viewOf } from './panes';

const log = logger('mods');
const clock = (ms: number): string => hhmm(new Date(ms));
const frag = (html: string): HTMLElement => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild as HTMLElement; };

export function placedRow(plugin: string | null, tree: ModTree, at: number, sessionId: string): HTMLElement | null {
  const t = clock(at), name = plugin || 'Mods';
  const root = viewOf(tree, { surface: 'row', sessionId, refused: (r) => { log.warn(name + ': row skipped, ' + r); } });
  if (!root) return null;
  const row = kit.wire(frag(kit.html.toolRow({ icon: 'mod', tool: name, text: true, word: t, attrs: { 'data-mod-row': plugin ?? '', 'aria-label': (plugin ? plugin + ' mod' : 'Mods') + ', ' + t } })));
  const after = document.createElement('div');
  after.className = 'k7-tool__after';
  after.append(root);
  row.append(after);
  return row;
}

export function logLine(l: ModLogLine): HTMLElement {
  const name = l.plugin || 'Mods';
  return frag(kit.html.systemLine({ icon: 'mod', word: { text: name, tone: l.level === 'warn' ? 'owe' : 'neutral' }, text: l.text, meta: clock(l.at), attrs: { 'data-mod-log': l.level, 'data-mod-row': l.plugin ?? '' } }));
}

export function placeLog(l: ModLogLine, _sessionId: string, quiet: boolean): HTMLElement {
  const row = logLine(l);
  surface.place?.(row, { quiet });
  return row;
}
export function placePlaced(p: ModPlaced, sessionId: string, quiet: boolean): HTMLElement | null {
  const row = placedRow(p.plugin, p.tree, p.at, sessionId);
  if (row) { row.setAttribute('data-mod-placed', p.id); surface.place?.(row, { quiet }); }
  return row;
}
