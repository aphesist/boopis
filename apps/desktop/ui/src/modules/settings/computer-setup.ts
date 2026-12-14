/* Settings › General › Add a server you rent (stories v7/bots-computer-setup 6a to 6l; ADR-0070): an engine takes its access key once;
   a bare server shows its key to trust, takes a key and a user, then the admin password once for Set it up. */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource, SetupState } from '../../data/places';
import { bareFlow } from './computer-bare';
import { esc, said } from './rows';

export type ServerStep = 'address' | 'trust' | 'unreachable' | 'engine' | 'key-wrong' | 'empty' | 'refused' | 'admin' | 'setting-up' | 'added' | 'install' | 'update';

const p = (text: string): string => '<p class="k7-type-s">' + esc(text) + '</p>';
const SERVER_WHY = 'A server you rent. Bots there keep working when this computer is off.';
const KEEPS = '<p class="k7-type-xs" style="color: var(--text-dim);">A bot there keeps its conversations, memory and keys on that server.</p>';
const field = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string =>
  kit.html.field({ id: 'hx-add-' + id, label, value, attrs: { 'data-add': id, autocomplete: 'off', spellcheck: 'false' }, ...more });

export interface ServerValues {
  address?: string; name?: string; error?: string;
  /** a bare server: the key it showed, the port and user, how the key is given, its public half, a key file's path, whether the server is added (its form is then read only) */
  fingerprint?: string; port?: string; user?: string; mode?: 'make' | 'file'; pub?: string; keyPath?: string; locked?: boolean;
  /** the setup's rows */
  setup?: SetupState;
  /** the bots already on the server, for the card of the ready step */
  bots?: readonly string[];
}

const ROWS: readonly (readonly [string, string, string])[] = [['engine', 'The engine', 'Bots run on it'], ['boopis', 'boopis', 'Rules and approvals'], ['docker', 'Docker', 'A computer for each bot']];
const setupRows = (st: SetupState | undefined): string => kit.html.card({ rows: ROWS.map(([, label, sub], i) => ({ label, sub: (st?.done ?? 0) > i ? 'Installed' : (st?.done ?? 0) === i ? 'Installing' : sub, wrap: true })) });

/** the key rows of 6f and 6d: made by boopis, or a file of the person's */
function keyRows(v: ServerValues): string {
  const file = v.mode === 'file', off = v.locked ? { disabled: true } : {};
  const choose = kit.html.field({ id: 'hx-add-key', label: 'Key', control: kit.html.segmented({ label: 'Key', items: [{ value: 'make', label: 'Make one' }, { value: 'file', label: 'Use a key file' }], value: file ? 'file' : 'make', attrs: { 'data-seg': 'key' } }) });
  const body = file ? field('keypath', 'Use a key file', v.keyPath ?? '', off)
    : kit.html.field({ id: 'hx-add-pub', ariaLabel: 'The new key, to copy', hint: 'Put this key on the server for that user, then test.', control: kit.html.well({ kind: 'code', text: v.pub ?? '', label: 'The new key, to copy', attrs: { 'data-wrap': '' } }), ...(v.error ? { error: v.error } : {}) });
  return choose + body + (file && v.error ? '<p class="k7-type-xs" style="color: var(--text-dim);">' + esc(v.error) + '</p>' : '');
}

/** the body of one step: the design's words as they are, the typed values put back; the key and the password are never put back */
export function serverBody(step: ServerStep, v: ServerValues = {}): string {
  const name = v.name || 'this server';
  switch (step) {
    case 'address': return p(SERVER_WHY) + field('address', 'Address', v.address ?? '') + KEEPS;
    case 'unreachable': return p(SERVER_WHY) + field('address', 'Address', v.address ?? '', { error: 'The server did not answer. Check the address.' }) + KEEPS;
    case 'trust': return p('The server answered with this key. If your host shows the same one, trust it.') + field('address', 'Address', v.address ?? '', { disabled: true }) + kit.html.well({ kind: 'code', text: v.fingerprint ?? '', label: 'The server\'s key', attrs: { 'data-wrap': '' } });
    case 'engine': case 'key-wrong':
      return p('The engine already runs there. Paste its access key.') + field('name', 'Name', v.name ?? '') +
        field('key', 'Access key', '', { secret: true, placeholder: 'Paste the key', ...(step === 'key-wrong' ? { error: 'The server refused that access key.' } : {}) });
    case 'empty': case 'refused': {
      const off = v.locked ? { disabled: true } : {};
      return p('Nothing runs there yet. boopis sets it up once, over SSH.') + field('name', 'Name', v.name ?? '', off) +
        '<div style="display: flex; gap: var(--sp-3);"><div style="flex: 0 0 calc(var(--ctl) * 3);">' + field('port', 'Port', v.port ?? '22', off) + '</div><div style="flex: 1 1 auto; min-width: 0;">' + field('user', 'User', v.user ?? '', off) + '</div></div>' + keyRows(v);
    }
    case 'admin': return p(`The key works. To set up ${name}, boopis needs the server's admin password once.`) + field('admin', 'Admin password', '', { secret: true, hint: 'boopis uses it once and doesn\'t keep it.' });
    case 'setting-up': return p('Setting up ' + name + '. This takes a few minutes.') + setupRows(v.setup) +
      '<div class="k7-pane__note">' + kit.html.progress({ label: 'Setting up ' + name, value: { read: v.setup?.done ?? 0, total: v.setup?.total ?? 3 }, caption: (v.setup?.done ?? 0) + 1 + ' of ' + (v.setup?.total ?? 3) }) + '</div>';
    case 'added': return p(`${name} is ready. Its bots run there, each in its own computer.`) + (v.bots?.length ? kit.html.card({ rows: v.bots.map((label) => ({ label })) }) : '');
    case 'update': return p('boopis will update itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Update boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
    case 'install': return p('boopis will put itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Install boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
  }
}

type Action = { label: string; variant?: 'ghost' | 'primary'; disabled?: boolean; tip?: string };
const SET_IT_UP: Action = { label: 'Set it up', variant: 'primary', disabled: true, tip: 'Test it first' };
const ACTIONS: Record<ServerStep, Action[]> = {
  address: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check', variant: 'primary' }],
  trust: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Trust and continue', variant: 'primary' }],
  unreachable: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check again', variant: 'primary' }],
  engine: [{ label: 'Back', variant: 'ghost' }, { label: 'Add', variant: 'primary' }],
  'key-wrong': [{ label: 'Back', variant: 'ghost' }, { label: 'Try again', variant: 'primary' }],
  empty: [{ label: 'Back', variant: 'ghost' }, { label: 'Test' }, SET_IT_UP],
  refused: [{ label: 'Back', variant: 'ghost' }, { label: 'Test again' }, SET_IT_UP],
  admin: [{ label: 'Back', variant: 'ghost' }, { label: 'Set it up', variant: 'primary' }],
  'setting-up': [{ label: 'Cancel', variant: 'ghost' }],
  added: [{ label: 'Done', variant: 'primary' }],
  install: [{ label: 'Back', variant: 'ghost' }, { label: 'Install', variant: 'primary' }],
  update: [{ label: 'Back', variant: 'ghost' }, { label: 'Update', variant: 'primary' }]
};

/** the step's dialog markup */
export function serverDialog(step: ServerStep, v: ServerValues = {}, id = 'hx-add'): string {
  const name = v.name || 'this server';
  const title = step === 'install' ? 'Install boopis on ' + name + '?' : step === 'update' ? 'Update boopis on ' + name + '?' : 'Add a server';
  return kit.html.dialog({ title, id, scrim: false, body: serverBody(step, v), actions: ACTIONS[step] });
}

/** open the add dialog over the app; returns how to close it */
export function openAddServer(src: PlacesSource, again?: { place: Place; step: 'key-wrong' | 'install' | 'update' }, address?: string): () => void {
  const over = document.createElement('div');
  over.className = 'hx-add-server';
  const vals: ServerValues = again ? { name: again.place.label } : address ? { address } : {};
  let added: Place | null = again?.place ?? null;
  let stop = (): void => undefined;
  const close = (): void => { stop(); over.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const input = (id: string): HTMLInputElement | null => over.querySelector<HTMLInputElement>('[data-add="' + id + '"]');
  const read = (id: string): string => input(id)?.value ?? '';
  const draw = (step: ServerStep, keep = false): void => {
    if (!keep) stop();
    const node = kit.wire(Object.assign(document.createElement('div'), { innerHTML: serverDialog(step, vals) }).firstElementChild as HTMLElement);
    node.dataset['step'] = step;
    over.replaceChildren(node);
    requestAnimationFrame(() => { node.querySelector<HTMLElement>('input:not([disabled])')?.focus(); });
  };
  const busy = (b: HTMLButtonElement, on: boolean): void => { b.disabled = on; };
  const clear = (id: string): void => { const i = input(id); if (i) i.value = ''; };
  const bare = bareFlow(src, { vals, draw, read, clear, close, busy, watch: (end) => { stop = end; } });
  over.addEventListener('click', (e) => {
    const t = e.target as Element, node = over.firstElementChild as HTMLElement | null, step = node?.dataset['step'] as ServerStep | undefined;
    if (!step) return;
    if (t.closest('[data-dialog-close]')) { close(); return; }
    const seg = t.closest<HTMLElement>('[data-seg="key"] [data-value]');
    if (seg) { bare.pick(step, seg.dataset['value'] === 'file' ? 'file' : 'make'); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return;
    const label = b.textContent?.trim() ?? '';
    if (bare.press(step, label, b)) return;
    if (label === 'Cancel') { close(); return; }
    if (label === 'Back') { if (again || step === 'install' || step === 'update') close(); else draw('address'); return; }
    if (step === 'address' || step === 'unreachable') {
      vals.address = read('address'); busy(b, true);
      src.checkServer(vals.address).then((r) => { vals.address = r.address; draw('engine'); }, () => bare.look(vals.address ?? ''));
    } else if (step === 'engine' || step === 'key-wrong') {
      vals.name = read('name'); const secret = read('key'); busy(b, true);
      const done = again ? src.rekey(again.place.id, secret) : src.addEngine(vals.name, vals.address ?? '', secret);
      // an access-key server has no Install or Update (it has no login for boopis); a set-up one gets them from its row
      done.then((place) => { added = place; close(); },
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
