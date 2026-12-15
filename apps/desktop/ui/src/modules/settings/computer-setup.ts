/* Settings › General › Add a server you rent (stories v7/bots-computer-setup 6a to 6g; ADR-0070): the person types an address, boopis
   does the rest; the password is asked for only when the person's own keys did not get in. */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource, SetupState } from '../../data/places';
import { esc, said } from './rows';

export type ServerStep = 'address' | 'password' | 'setting-up' | 'added' | 'failed' | 'install' | 'update';

const p = (text: string): string => '<p class="k7-type-s">' + esc(text) + '</p>';
const SERVER_WHY = 'A server you rent. Bots there keep working when this computer is off.';
const KEEPS = '<p class="k7-type-xs" style="color: var(--text-dim);">A bot there keeps its conversations, memory and keys on that server.</p>';
const field = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string =>
  kit.html.field({ id: 'hx-add-' + id, label, value, attrs: { 'data-add': id, autocomplete: 'off', spellcheck: 'false' }, ...more });

export interface ServerValues {
  address?: string; name?: string; error?: string;
  /** the password step shows a key file's path instead of the password */
  file?: boolean; keyFile?: string;
  /** the setup's rows */
  setup?: SetupState;
  /** the bots already on the server, for the card of the ready step */
  bots?: readonly string[];
}

const ROWS: readonly (readonly [string, string])[] = [['The engine', 'Bots run on it'], ['boopis', 'Rules and approvals'], ['Docker', 'A computer for each bot']];
const setupRows = (st: SetupState | undefined): string => kit.html.card({ rows: ROWS.map(([label, sub], i) => ({ label, sub: (st?.done ?? 0) > i ? 'Installed' : (st?.done ?? 0) === i ? 'Installing' : sub, wrap: true })) });

/** the name a server goes by: its host, as typed (`user@host:port` without the user and the port) */
export const nameOf = (address: string): string => address.trim().replace(/^.*@/, '').replace(/:\d+$/, '') || 'this server';

/** the body of one step: the design's words as they are, the typed values put back; the password is never put back */
export function serverBody(step: ServerStep, v: ServerValues = {}): string {
  const name = v.name || 'this server';
  switch (step) {
    case 'address': return p(SERVER_WHY) + field('address', 'Address', v.address ?? '', { placeholder: 'host, user@host or host:port', ...(v.error ? { error: v.error } : {}) }) + KEEPS;
    case 'password':
      return p(`To set up ${name}, boopis needs its password once.`) + (v.file
        ? field('keyfile', 'Key file', v.keyFile ?? '', v.error ? { error: v.error } : {})
        : field('password', 'Password', '', { secret: true, ...(v.error ? { error: v.error } : {}) }) + '<p class="k7-type-xs">' + kit.html.button({ label: 'Use a key file', variant: 'ghost', size: 28, attrs: { 'data-add-file': '' } }) + '</p>');
    case 'setting-up': return p('Setting up ' + name + '. This takes a few minutes.') + setupRows(v.setup) +
      '<div class="k7-pane__note">' + kit.html.progress({ label: 'Setting up ' + name, value: { read: v.setup?.done ?? 0, total: v.setup?.total ?? 3 }, caption: (v.setup?.done ?? 0) + 1 + ' of ' + (v.setup?.total ?? 3) }) + '</div>';
    case 'failed': return p('Setup didn\'t finish.');
    case 'added': return p(`${name} is ready. Its bots run there, each in its own computer.`) + (v.bots?.length ? '<p class="k7-type-xs" style="color: var(--text-dim);">Bots here</p>' + kit.html.card({ rows: v.bots.map((label) => ({ label })) }) : '');
    case 'update': return p('boopis will update itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Update boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
    case 'install': return p('boopis will put itself on ' + name + '.') + kit.html.card({ rows: [{ label: 'Install boopis', sub: 'To keep your rules and approvals there', wrap: true }] });
  }
}

type Action = { label: string; variant?: 'ghost' | 'primary' };
const ACTIONS: Record<ServerStep, Action[]> = {
  address: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Add', variant: 'primary' }],
  password: [{ label: 'Back', variant: 'ghost' }, { label: 'Set it up', variant: 'primary' }],
  'setting-up': [{ label: 'Cancel', variant: 'ghost' }],
  failed: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Try again', variant: 'primary' }],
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

const POLL_MS = 1000;

/** open the add dialog over the app; returns how to close it */
export function openAddServer(src: PlacesSource, again?: { place: Place; step: 'install' | 'update' }, address?: string): () => void {
  const over = document.createElement('div');
  over.className = 'hx-add-server';
  const vals: ServerValues = again ? { name: again.place.label } : address ? { address, name: nameOf(address) } : {};
  let id: string | null = again?.place.id ?? null, stop = (): void => undefined;
  const close = (): void => { stop(); over.remove(); document.removeEventListener('keydown', key, true); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const input = (f: string): HTMLInputElement | null => over.querySelector<HTMLInputElement>('[data-add="' + f + '"]');
  const draw = (step: ServerStep, keep = false): void => {
    if (!keep) stop();
    const node = kit.wire(Object.assign(document.createElement('div'), { innerHTML: serverDialog(step, vals) }).firstElementChild as HTMLElement);
    node.dataset['step'] = step;
    over.replaceChildren(node);
    requestAnimationFrame(() => { node.querySelector<HTMLElement>('input:not([disabled])')?.focus(); });
  };
  const watch = (): void => {
    let last = -1, done = false;
    const timer = setInterval(() => {
      void src.setupState(id ?? '').then((st) => {
        if (st.state === 'done') {
          if (done) return;
          done = true;
          void src.serverBots(id ?? '').catch((): string[] => []).then((bots) => { vals.bots = bots; draw('added'); });
        } else if (st.state === 'failed') {
          // the one word the host gives: the password was wrong; anything else is for Diagnostics
          if (st.reason === 'wrong_password') { vals.error = 'That password didn\'t work.'; draw('password'); } else draw('failed');
        } else if (st.state === 'running' && st.done !== last) { last = st.done; vals.setup = st; draw('setting-up', true); }
      }, () => undefined);
    }, POLL_MS);
    stop = () => { clearInterval(timer); };
  };
  /** one connect: the answer says what is next */
  const connect = (b: HTMLButtonElement, from: ServerStep, opts?: { password?: string; keyFile?: string }): void => {
    b.disabled = true;
    src.connect(vals.address ?? '', opts).then((r) => {
      id = r.id;
      delete vals.error;
      if (r.step === 'password') draw('password');
      else if (r.step === 'ready') close();
      else { vals.setup = { state: 'running', stage: null, done: 0, total: 3, reason: null }; draw('setting-up'); watch(); }
    }, (e: unknown) => {
      vals.error = said(e);
      draw(from === 'password' ? 'password' : 'address');
    });
  };
  over.addEventListener('click', (e) => {
    const t = e.target as Element, node = over.firstElementChild as HTMLElement | null, step = node?.dataset['step'] as ServerStep | undefined;
    if (!step) return;
    if (t.closest('[data-dialog-close]')) { close(); return; }
    if (t.closest('[data-add-file]')) { e.preventDefault(); vals.file = true; delete vals.error; draw('password'); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return;
    const label = b.textContent?.trim() ?? '';
    if (step === 'setting-up' && label === 'Cancel') { if (id) void src.cancelSetup(id).catch(() => undefined); close(); return; }
    if (label === 'Cancel' || label === 'Done') { close(); return; }
    if (label === 'Back') { if (again) close(); else { delete vals.error; vals.file = false; draw('address'); } return; }
    if (step === 'address') {
      vals.address = (input('address')?.value ?? '').trim(); vals.name = nameOf(vals.address);
      if (vals.address) { vals.file = false; connect(b, step); }
    } else if (step === 'failed') connect(b, step);
    else if (step === 'password') {
      const pw = input('password'), file = input('keyfile'), password = pw?.value ?? '', keyFile = file?.value.trim() ?? '';
      // the password is read, then emptied at once: nothing here keeps it
      if (pw) pw.value = '';
      if (vals.file) { vals.keyFile = keyFile; if (keyFile) connect(b, step, { keyFile }); } else if (password) connect(b, step, { password });
    } else if (again) {
      b.disabled = true;
      src.installPlugin(again.place.id).then(close, (err: unknown) => { kit.notify(said(err)); close(); });
    }
  });
  document.addEventListener('keydown', key, true);
  draw(again?.step ?? 'address');
  (document.getElementById('hx-app') ?? document.body).append(over);
  return close;
}
