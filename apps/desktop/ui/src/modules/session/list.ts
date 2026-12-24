import { emit } from '../../core/bus';
import { esc, frag } from '../../core/dom';
import { announce, kit } from '@boopis/ui';
import { data } from '../../data';
import type { SessionSummary } from '../../data';
import { isDraft, selectSession, toConversation, VIEW } from './conversation';
import { onChanged } from './state';
import { modKeyOf } from './keys';
import { needWord, sectionOf, SECTIONS, SECTION_TITLES } from './sections';

export function mountList(root: HTMLElement): void {
  root.classList.add('ssl');
  let settledOpen = false, renaming: string | null = null;
  const sessions = () => data().sessions;
  function rowHTML(s: SessionSummary, o: { current: boolean; settled: boolean }): string {
    const need = o.settled || sectionOf(s) !== 'needs' ? '' : needWord(s);
    return kit.html.listRow({
      variant: 'session', title: s.title, current: o.current, ...(s.model ? { model: s.model } : {}), ...(s.branch ? { branch: s.branch } : {}),
      ...(need ? { needs: true, count: need } : s.running && !o.settled ? { working: true } : s.when ? { time: s.when } : {}),
      attrs: { 'data-id': s.id, 'data-settled': o.settled ? '' : null, 'data-hx-focus': o.current ? 'list' : null,
        'aria-label': [s.title, s.branch, need || (s.running && !o.settled ? '' : s.when)].filter(Boolean).join(' ') + (need ? ', needs you' : s.running && !o.settled ? ', working' : '') + (o.settled ? ', settled' : '') }
    });
  }
  const listOf = (title: string, rowsHTML: string): string => '<div class="k7-list" role="listbox" aria-label="' + esc(title) + ' sessions">' + rowsHTML + '</div>';
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-kit~="ListRow"]')];
  function rove(r: HTMLElement | null | undefined): void { rows().forEach((x) => { x.tabIndex = x === r ? 0 : -1; }); }
  function draw(): void {
    const a = document.activeElement as HTMLElement | null;
    const focusId = a && root.contains(a) ? a.closest<HTMLElement>('[data-id]')?.dataset['id'] ?? null : null;
    const list = sessions().list.get().filter((s) => !isDraft(s.id)), settled = sessions().archived.get();
    const cur = isDraft(VIEW.current) ? VIEW.from : VIEW.current;
    let out = '';
    for (const sec of SECTIONS) {
      const of = list.filter((s) => sectionOf(s) === sec);
      if (of.length) out += kit.html.sectionHead({ title: SECTION_TITLES[sec], count: String(of.length) }) + listOf(SECTION_TITLES[sec], of.map((s) => rowHTML(s, { current: s.id === cur, settled: false })).join(''));
    }
    if (settled.length) {
      out += kit.html.sectionHead({ title: 'Settled', count: String(settled.length), disclosure: true, collapsed: !settledOpen, attrs: { 'data-fold': '' } }) + (settledOpen ? listOf('Settled', settled.map((s) => rowHTML(s, { current: false, settled: true })).join('')) : '');
    }
    if (!list.length && !settled.length) out = kit.html.emptyState({ text: 'No sessions yet', place: 'list' });
    root.innerHTML = out;
    if (!rows().some((r) => r.tabIndex === 0)) rove(rows()[0]);
    if (renaming) startRename(renaming);
    else if (focusId) { const r = root.querySelector<HTMLElement>('[data-kit~="ListRow"][data-id="' + CSS.escape(focusId) + '"]'); if (r) { rove(r); r.focus({ preventScroll: true }); } }
  }
  const idOf = (n: Element | null): string | null => n?.closest<HTMLElement>('[data-kit~="ListRow"]')?.dataset['id'] ?? null;
  const settledRow = (id: string): boolean => sessions().archived.get().some((s) => s.id === id);
  function open(id: string): void {
    if (settledRow(id)) { restore(id); return; }
    if (sessions().list.get().some((s) => s.id === id) && id !== VIEW.current) selectSession(id);
  }
  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-fold]')) { settledOpen = !settledOpen; draw(); root.querySelector<HTMLElement>('[data-fold] button')?.focus(); return; }
    const id = idOf(t); if (id) open(id);
  });
  function menu(row: HTMLElement): void {
    const id = row.dataset['id'] as string, settled = settledRow(id);
    kit.openMenu(row, {
      label: 'Session', place: 'below', align: 'start',
      entries: settled ? [{ label: 'Restore', icon: 'unarchive', value: 'restore' }]
        : [{ label: 'Rename', icon: 'pen', value: 'rename', keys: 'F2' }, ...(data().info.unavailable['sessions.fork'] ? [] : [{ label: 'Fork', icon: 'fork', value: 'fork' }]), { label: 'Settle', icon: 'check', value: 'settle' }],
      onSelect: (v) => { if (v === 'rename') startRename(id); else if (v === 'fork') fork(id); else if (v === 'settle') settle(id); else restore(id); }
    });
  }
  root.addEventListener('contextmenu', (e) => { const r = (e.target as Element).closest<HTMLElement>('[data-kit~="ListRow"]'); if (r) { e.preventDefault(); menu(r); } });
  root.addEventListener('keydown', (e) => {
    const r = (e.target as Element).closest?.<HTMLElement>('[data-kit~="ListRow"]') ?? null;
    if (e.key === 'Escape' && !renaming) { e.preventDefault(); e.stopPropagation(); toConversation(); return; }
    if (!r || e.target !== r || modKeyOf(e) || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.dataset['id'] as string); return; }
    if (e.key === 'F2') { e.preventDefault(); if (!settledRow(r.dataset['id'] as string)) startRename(r.dataset['id'] as string); return; }
    if (e.key === 'F10' && e.shiftKey) { e.preventDefault(); menu(r); return; }
    const list = rows(), i = list.indexOf(r);
    const n = ({ ArrowDown: i + 1, j: i + 1, ArrowUp: i - 1, k: i - 1, Home: 0, End: list.length - 1 } as Record<string, number>)[e.key];
    if (n == null) return;
    e.preventDefault(); e.stopPropagation();
    const t = list[Math.max(0, Math.min(list.length - 1, n))]; if (t) { rove(t); t.focus(); }
  }, true);
  function fork(id: string): void {
    const s = sessions().list.get().find((x) => x.id === id);
    const n = sessions().fork(id);
    if (n) { selectSession(n.id); announce('Forked ' + (s ? s.title : '')); }
  }
  function startRename(id: string): void {
    renaming = id;
    const r = root.querySelector<HTMLElement>('[data-kit~="ListRow"][data-id="' + CSS.escape(id) + '"]'), s = sessions().list.get().find((x) => x.id === id);
    const t = r?.querySelector<HTMLElement>('.k7-lrow__title');
    if (!r || !s || !t) { renaming = null; return; }
    const input = frag<HTMLInputElement>('<input class="k7-reset k7-lrow__rename" type="text" aria-label="Rename session" spellcheck="false">');
    input.value = s.title;
    t.replaceWith(input); input.focus(); input.select();
    const done = (save: boolean): void => {
      if (renaming !== id) return; renaming = null;
      if (save && input.value.trim()) { sessions().rename(id, input.value.trim()); if (id === VIEW.current) emit('hx:title', { title: input.value.trim(), project: s.project, tab: 'session' }); }
      draw(); const nr = root.querySelector<HTMLElement>('[data-kit~="ListRow"][data-id="' + CSS.escape(id) + '"]'); if (nr) { rove(nr); nr.focus(); }
    };
    input.addEventListener('click', (e) => { e.stopPropagation(); });
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    input.addEventListener('blur', () => { done(true); });
  }
  function settle(id: string): void {
    const list = sessions().list.get(), i = list.findIndex((s) => s.id === id); if (i < 0) return;
    const s = list[i] as SessionSummary;
    sessions().archive(id);
    const rest = sessions().list.get();
    if (VIEW.current === id && rest.length) selectSession((rest[Math.min(i, rest.length - 1)] as SessionSummary).id);
    const next = rows()[0]; if (next) { rove(next); next.focus(); }
    kit.notify('Settled "' + s.title + '"', { action: { label: 'Undo', onClick: () => { restore(id); } } });
  }
  function restore(id: string): void { sessions().restore(id); }
  sessions().list.subscribe(draw);
  sessions().archived.subscribe(draw);
  onChanged(draw);
  draw();
}
