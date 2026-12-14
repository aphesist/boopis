/* Settings › General › Add a server you rent (stories v7/bots-computer-setup 6a, 6c, 6e, 6i, 6j, 6l; ADR-0070): the address first, then the access
   key, pasted once and never drawn again; an engine with no boopis plugin, or an older one, gets the confirm to install or update it. */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource } from '../../data/places';
import { esc, said } from './rows';

export type ServerStep = 'address' | 'unreachable' | 'engine' | 'key-wrong' | 'install' | 'update';

const p = (text: string): string => '<p class="k7-type-s">' + esc(text) + '</p>';
const SERVER_WHY = 'A server you rent. Bots there keep working when this computer is off.';
const KEEPS = '<p class="k7-type-xs" style="color: var(--text-dim);">A bot there keeps its conversations, memory and keys on that server.</p>';
const field = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string =>
  kit.html.field({ id: 'hx-add-' + id, label, value, attrs: { 'data-add': id, autocomplete: 'off', spellcheck: 'false' }, ...more });

export interface ServerValues { address?: string; name?: string; error?: string }

/** the body of one step: the design's words as they are, the typed values put back; the key is never put back */
export function serverBody(step: ServerStep, v: ServerValues = {}): string {
  const name = v.name || 'this server';
  switch (step) {
    case 'address': return p(SERVER_WHY) + field('address', 'Address', v.address ?? '') + KEEPS;
    case 'unreachable': return p(SERVER_WHY) + field('address', 'Address', v.address ?? '', { error: 'The server did not answer. Check the address.' }) + KEEPS;
    case 'engine': case 'key-wrong':
      return p('The engine already runs there. Paste its access key.') + field('name', 'Name', v.name ?? '') +
        field('key', 'Access key', '', { secret: true, placeholder: 'Paste the key', ...(step === 'key-wrong' ? { error: 'The server refused that access key.' } : {}) });
    case 'update': return p('boopis will update itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Update boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
    case 'install': return p('boopis will put itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Install boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
  }
}

const ACTIONS: Record<ServerStep, { label: string; variant: 'ghost' | 'primary' }[]> = {
  address: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check', variant: 'primary' }],
  unreachable: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check again', variant: 'primary' }],
  engine: [{ label: 'Back', variant: 'ghost' }, { label: 'Add', variant: 'primary' }],
  'key-wrong': [{ label: 'Back', variant: 'ghost' }, { label: 'Try again', variant: 'primary' }],
  install: [{ label: 'Back', variant: 'ghost' }, { label: 'Install', variant: 'primary' }],
  update: [{ label: 'Back', variant: 'ghost' }, { label: 'Update', variant: 'primary' }]
};

/** the step's dialog markup */
export function serverDialog(step: ServerStep, v: ServerValues = {}, id = 'hx-add'): string {
  const name = v.name || 'this server';
  const title = step === 'install' ? 'Install boopis on ' + name + '?' : step === 'update' ? 'Update boopis on ' + name + '?' : 'Add a server';
  return kit.html.dialog({ title, id, scrim: false, body: serverBody(step, v), actions: ACTIONS[step] });
}

/** a server's plugin needs, from the place the host returned */
export function stepAfterAdd(place: Place): ServerStep | null { return place.needs === 'install' ? 'install' : place.needs === 'update' ? 'update' : null; }

/** open the add dialog over the app; returns how to close it */
export function openAddServer(src: PlacesSource, again?: { place: Place; step: 'key-wrong' | 'install' | 'update' }): () => void {
  const over = document.createElement('div');
  over.className = 'hx-add-server';
  const vals: ServerValues = again ? { name: again.place.label } : {};
  let added: Place | null = again?.place ?? null;
  const close = (): void => { over.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const read = (id: string): string => over.querySelector<HTMLInputElement>('[data-add="' + id + '"]')?.value ?? '';
  const draw = (step: ServerStep): void => {
    const node = kit.wire(Object.assign(document.createElement('div'), { innerHTML: serverDialog(step, vals) }).firstElementChild as HTMLElement);
    node.dataset['step'] = step;
    over.replaceChildren(node);
    requestAnimationFrame(() => { node.querySelector<HTMLElement>('input')?.focus(); });
  };
  const busy = (b: HTMLButtonElement, on: boolean): void => { b.disabled = on; };
  over.addEventListener('click', (e) => {
    const t = e.target as Element, node = over.firstElementChild as HTMLElement | null, step = node?.dataset['step'] as ServerStep | undefined;
    if (!step) return;
    if (t.closest('[data-dialog-close]')) { close(); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.disabled) return;
    const label = b.textContent?.trim();
    if (label === 'Cancel') { close(); return; }
    if (label === 'Back') { if (again || step === 'install' || step === 'update') close(); else draw('address'); return; }
    if (step === 'address' || step === 'unreachable') {
      vals.address = read('address'); busy(b, true);
      src.checkServer(vals.address).then((r) => { vals.address = r.address; draw('engine'); }, () => { draw('unreachable'); });
    } else if (step === 'engine' || step === 'key-wrong') {
      vals.name = read('name'); const secret = read('key'); busy(b, true);
      const done = again ? src.rekey(again.place.id, secret) : src.addEngine(vals.name, vals.address ?? '', secret);
      done.then((place) => { added = place; const next = again ? null : stepAfterAdd(place); if (next) draw(next); else close(); },
        (err: unknown) => { const m = said(err); if (m.includes('refused that access key')) draw('key-wrong'); else { kit.notify(m); busy(b, false); } });
    } else if (added) {
      busy(b, true);
      src.installPlugin(added.id).then(close, (err: unknown) => { kit.notify(said(err)); close(); });
    }
  });
  document.addEventListener('keydown', key, true);
  draw(again?.step ?? 'address');
  (document.getElementById('hx-app') ?? document.body).append(over);
  return close;
}
