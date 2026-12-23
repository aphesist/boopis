/* Settings › General › This computer (stories v7/bots-computer-setup 5a to 5e, 6j): where bots work and the containers' state, with the
   install and what to do when it stops. The container program is named only in its own row. Drawn only where the host has places. */
import { kit } from '@boopis/ui';
import type { RowOpts } from '@boopis/ui';
import { data } from '../../data';
import type { LendState, Place, PlacesSource } from '../../data/places';
import { actionsHTML, buttonHTML, esc, openSelect, said, section, switchHTML } from './rows';
import { fill } from './page';
import { openAddServer } from './computer-setup';
import { changeDefault } from './computer-move';
import { askRemove } from './computer-remove';
import { openLend, openPair } from './computer-pair-flow';
import { awakeRow, wakeNote } from './computer-awake';

const box = (ps: readonly Place[]): Place | undefined => ps.find((p) => p.kind === 'container');
const here = (ps: readonly Place[]): Place | undefined => ps.find((p) => p.kind === 'here');
const servers = (ps: readonly Place[]): Place[] => ps.filter((p) => p.engine || p.unfinished);
const yours = (ps: readonly Place[]): Place[] => ps.filter((p) => p.yours);
/** what this computer's own lend screen last said (read when the section is drawn, and after the person changes it) */
let lendNow: LendState | null = null;
/** the computers of yours being woken now, and those that did not wake (their rows say so until the next try) */
const waking = { on: new Set<string>(), failed: new Set<string>() };
const usable = (p: Place): boolean => !p.hidden && !p.engine && !p.unfinished && (p.kind === 'container' ? ['ready', 'download', 'downloading'].includes(p.state) : p.state === 'ok');
const tint = (label: string, act: string): string => actionsHTML(buttonHTML(label, { attrs: { 'data-computer': act } }));

/** where new bots work, in words: "This computer, a container for each bot" for the container */
export function defaultWords(ps: readonly Place[]): string {
  const d = ps.find((p) => p.isDefault) ?? here(ps);
  return !d ? 'This computer' : d.kind === 'container' ? 'This computer, a container for each bot' : d.label;
}

/** a server that runs the engine: its name, always on (or "Not answering"); a server boopis set up gets Install or Update for boopis there; each can be removed */
export function serverRow(p: Place): RowOpts {
  const btn = (label: string, what: string, ghost = false): string => buttonHTML(label, { ...(ghost ? { variant: 'ghost' as const } : {}), attrs: { 'data-computer': what, 'data-server': p.id } });
  /* one whose first connection stopped is not a place yet: its name and Remove (adding it again finishes it) */
  if (p.unfinished) return { label: p.label, control: actionsHTML(btn('Remove', 'remove', true)) };
  const sub = p.state === 'failed' ? 'Not answering' : 'Always on';
  const first = p.setUp && (p.needs === 'install' || p.needs === 'update') ? btn(p.needs === 'install' ? 'Install' : 'Update', p.needs) : '';
  return { label: p.label, sub, control: actionsHTML(first + btn('Remove', 'remove', true)) };
}

/** the Containers row: what state they are in, and the one thing to do */
export function containersRow(c: Place): RowOpts {
  const name = c.installs ?? 'Docker', row = (sub: string, control?: string): RowOpts => ({ label: 'Containers', sub, wrap: true, ...(control ? { control } : {}) });
  switch (c.state) {
    case 'needs_runtime': return row(name + ' isn\'t installed. boopis installs it; your system will ask for your password.', tint('Install ' + name, 'install'));
    case 'installing': return row('Installing ' + name);
    case 'install_failed': return row((c.reason ?? 'The install stopped.') + ' Try again, or install it yourself and check again.', tint('Try again', 'install'));
    case 'manual': return row(c.reason ?? 'Install it yourself, then check again.', tint('Check again', 'check'));
    case 'restart': return row(c.reason ?? 'Restart this computer to finish, then check again.', tint('Check again', 'check'));
    case 'stopped': return row('Start your containers, then check again.', tint('Check again', 'check'));
    case 'downloading': return row('Downloading the bots\' container');
    default: return row('Containers are ready');
  }
}

/** the section's markup for the places the host listed */
export function computerHTML(ps: readonly Place[], lend: LendState | null = lendNow): string {
  const c = box(ps), h = here(ps);
  if (!c) return '';
  const rows: RowOpts[] = [
    { label: 'Where bots work', sub: defaultWords(ps), control: tint('Change', 'change') },
    containersRow(c),
    { label: 'A server you rent', sub: 'Always on', control: tint('Add a server', 'server') },
    ...servers(ps).map(serverRow),
    { label: 'A computer of yours', sub: 'Paired by a code', control: tint('Add a computer of yours', 'yours') },
    ...yours(ps).map((p) => awakeRow(p, waking)),
    { label: 'Other computers can send bots here', sub: 'boopis turns on SSH, and waking over the network if this computer can', wrap: true, control: switchHTML('computer-lend', 'Other computers can send bots here', !!lend?.on) },
    ...(c.runtime ? [{ label: 'Container program', value: c.runtime }] : []),
    /* straight on the computer, for one where no container program answers: never offered once one does */
    ...(h && c.state !== 'ready' && c.state !== 'download' && c.state !== 'downloading'
      ? [{ label: 'Without containers', sub: 'Bots work straight on your files.', wrap: true, control: switchHTML('computer-here', 'Without containers', !!h.isDefault) }] : [])
  ];
  const notes = yours(ps).map((p) => wakeNote(p, waking)).join('');
  const note = notes + (c.state === 'installing' ? '<div class="k7-pane__note">' + kit.html.progress({ label: 'Installing ' + (c.installs ?? 'Docker') }) + '</div>' : '');
  return section('This computer', rows, { 'data-part': 'computer' }) + note + (c.page && c.state === 'manual' ? '<p class="k7-pane__note"><a href="' + esc(c.page) + '">How to install it</a></p>' : '');
}

/** wire the section once: a press does the one thing it names; a refused change says why in a notice and the section is drawn again */
function wire(sec: HTMLElement, src: PlacesSource): void {
  const fail = (e: unknown): void => { kit.notify(said(e)); renderComputer(sec, src); };
  sec.addEventListener('click', (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-computer]');
    const kind = act?.dataset['computer'];
    if (!act || !kind) return;
    if (kind === 'install' && !act.dataset['server']) void src.installRuntime().catch(fail);
    else if (kind === 'check') void src.checkRuntime().catch(fail);
    else if (kind === 'server') openAddServer(src);
    else if (kind === 'yours') openPair(src);
    else if (kind === 'remove') {
      const place = src.list.get().find((p) => p.id === act.dataset['server']);
      if (place) askRemove(src, place, () => { renderComputer(sec, src); });
    }
    else if (kind === 'install' || kind === 'update') {
      const place = src.list.get().find((p) => p.id === act.dataset['server']);
      if (place) openAddServer(src, { place, step: kind });
    }
    else if (kind === 'change') {
      const now = src.list.get(), d = now.find((p) => p.isDefault);
      openSelect(act, {
        label: 'Where bots work', value: d?.id ?? '',
        choices: now.filter((p) => !p.hidden && (usable(p) || p.id === d?.id || p.kind === 'container')).map((p) => ({ value: p.id, label: p.label, desc: p.kind === 'container' ? 'A container for each bot' : p.hint })),
        onPick: (id) => { void changeDefault(src, id).catch(fail); }
      });
    }
  });
  const seen = (s: LendState): void => { lendNow = s; renderComputer(sec, src); };
  sec.addEventListener('ui:change', (e) => {
    const set = (e.target as HTMLElement).dataset['set'], on = (e as CustomEvent<{ value: boolean }>).detail.value;
    if (set === 'computer-awake') {
      const id = (e.target as HTMLElement).dataset['server'] ?? '';
      if (on && id && !waking.on.has(id)) {
        waking.on.add(id); waking.failed.delete(id); renderComputer(sec, src);
        void src.wake(id).catch(() => { waking.failed.add(id); }).finally(() => { waking.on.delete(id); renderComputer(sec, src); void src.refresh(); });
      }
    } else if (set === 'computer-lend') {
      if (on) openLend(src, () => { void src.lend('state').then(seen, () => undefined); });
      else void src.lend('off').then(seen, fail);
    } else if (set === 'computer-here') void changeDefault(src, on ? 'here' : 'auto').then(() => {
      if (!on && here(src.list.get())?.isDefault) kit.notify('Bots stay here until containers are ready.');
      renderComputer(sec, src);
    }, fail);
  });
}

/** draw the section into `sec` from the host's places */
function renderComputer(sec: HTMLElement, src: PlacesSource): void { fill(sec, computerHTML(src.list.get())); }

/** draw the section into `host` and keep it as the host's places change; nothing where the host has none */
export function mountComputer(host: HTMLElement): () => void {
  const src = data().places;
  if (!src) return () => undefined;
  wire(host, src);
  renderComputer(host, src);
  void src.refresh();
  const again = setInterval(() => { if (yours(src.list.get()).length) void src.refresh(); }, 20_000);
  void src.lend('state').then((s) => { lendNow = s; renderComputer(host, src); }, () => undefined);
  const off = src.list.subscribe(() => { renderComputer(host, src); });
  return () => { clearInterval(again); off(); };
}
