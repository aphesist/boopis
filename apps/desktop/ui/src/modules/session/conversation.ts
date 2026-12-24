import { followZone, revealClear } from '../chat/follow-zone';
import { followEnd } from '../chat/follow-end';
import { belowPointer, NEWS } from '../chat/below';
import { emit, on } from '../../core/bus';
import { el, isMac, reduced } from '../../core/dom';
import { provide, provideDetails } from '../../core/registry';
import { announce, card as hostCard, keepPlace, kit, markdown } from '@boopis/ui';
import { data } from '../../data';
import type { AgentTurn, GateFail, ConversationEvent, FormSpec, FormStatus, SessionSummary, ThreadLine, Turn, UserTurn } from '../../data';
import { clock } from '../../host/map';
import { sessionComposer } from './composer';
import type { SessionComposer } from './composer';
import { copyText, mdOf } from './shared';
import { openDiff } from './details';
import { childrenBlock, resetChildren, upsertChild } from './children';
import type { ChildHost } from './children';
import { councilAnswers, councilBlock, councilFoot, showsBlock } from './council';
import { reportAttention, changed } from './state';
import { surface } from '../mods/surfaces';
import { answeredModel, syncDividers } from './attribution';
import { resolvePaths, wireRefs } from '../chat/refs';
import { findRanges, wash } from './find';
import { REWIND_BASE, asV7, lineEl, rewindSheet, say, showSheet, v7Attrs, watchTyping } from './s0';
import { later } from '../chat/compose';
import type { RewindSheet } from './s0';
import { mountNew } from './new';
import type { NewScreen } from './new';
import { openModel, openCarefulFor, openEffort, openFolder, launchView } from './launch';
import { followEngine } from '../chat/engine';
import { REPLY_STOPPED } from '../../host/live/interrupted';
import { blankCard, blankLine, blankPara, blanksIn, splitAt, tickCountdowns } from './blank-view';
import { approvalCard, askShape, footOf, isOpen, lapsedCard, sayTurn, statusOf, stepRows, tasksCard, toolRow, workLine } from './turn';
import type { AskState } from './turn';
import { unsavedWords } from '../../data/ship-words';

export const VIEW = {
  root: null as HTMLElement | null, scroll: null as HTMLElement | null, col: null as HTMLElement | null, composer: null as SessionComposer | null,
  end: null as import('../chat/follow-end').FollowEnd | null, below: null as import('../chat/below').Below | null,
  current: 's1', from: null as string | null,
  blank: null as string | null
};
const sessions = () => data().sessions;
const controls = () => data().sessionControls;
const conv = () => sessions().conversation(VIEW.current);
export const isRunning = (id: string): boolean => sessions().conversation(id).snapshot().turns.some((t) => t.role === 'assistant' && t.status === 'running');
const childHost = (): ChildHost => ({ col: () => VIEW.col, now: Date.now, stop: sessions().stopChild ? (id) => sessions().stopChild?.(VIEW.current, id) : undefined, transcript: sessions().childTranscript ? (id) => sessions().childTranscript?.(VIEW.current, id) ?? Promise.reject(new Error('unavailable')) : undefined });

const TURNS = new Map<string, AgentTurn>();
const USERS = new Map<string, UserTurn>();
const ASKS = new Map<string, AskState>();
const CLOCKS = new Map<string, number>();
const turnsEls = (): HTMLElement[] => (VIEW.col ? [...VIEW.col.querySelectorAll<HTMLElement>('[data-hx-turn]')] : []);
const lastTurn = (): HTMLElement | undefined => turnsEls().slice(-1)[0];
const turnNode = (id: string): HTMLElement | null => VIEW.col?.querySelector<HTMLElement>('[data-turn-id="' + CSS.escape(id) + '"]') ?? null;
export function rove(t: HTMLElement | undefined, focus?: boolean): void {
  turnsEls().forEach((x) => { x.tabIndex = x === t ? 0 : -1; x.removeAttribute('data-hx-focus'); });
  if (!t) return;
  t.setAttribute('data-hx-focus', 'messages');
  if (focus) { t.focus({ preventScroll: true }); t.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
}
const grown = (): void => { VIEW.below?.news(NEWS); VIEW.end?.grew(); };

function turnEl(kind: 'user' | 'agent', id: string, label: string): HTMLElement {
  return el('div', { class: 'ss-turn k7-thread', 'data-kind': 'session', 'data-turn': kind, 'data-turn-id': id, 'data-hx-turn': '', role: 'article', tabindex: '-1', 'aria-label': label });
}
const proseText = (paras: readonly string[], bullets?: readonly string[]): string => [...paras, ...(bullets?.length ? [bullets.map((b) => '- ' + b).join('\n')] : [])].join('\n\n');
const base = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
const roots = (): string[] => { const c = data().details.environment.get().cwd; return c ? [c] : []; };
function prose(text: string): HTMLElement {
  const p = markdown(text, {});
  void resolvePaths(p, roots());
  return p;
}
function userTurn(u: UserTurn): HTMLElement {
  USERS.set(u.id, u);
  const t = turnEl('user', u.id, 'You, ' + u.at);
  const b = kit.bubble({ kind: 'user', text: u.text });
  if (u.attachments?.length) b.append(el('p', { class: 'ss-attached', role: 'list', 'aria-label': 'Attached' }, u.attachments.map((a) => { const c = kit.inlineChip({ kind: 'reference', text: a.name, ...(a.path ? { attrs: { 'data-tip': a.path, role: 'listitem' } } : { attrs: { role: 'listitem' } }) }); return c; })));
  t.append(b);
  kit.hoverBeside(userActs(u.id), b);
  return t;
}
function userActs(id: string): HTMLElement {
  const bar = kit.hoverBar({ label: 'Actions on your message', actions: [{ value: 'copy', icon: 'copy', label: 'Copy your message', tip: 'Copy' }, { value: 'edit', icon: 'pen', label: 'Edit as a new message', tip: 'Edit' }] });
  bar.addEventListener('ui:act', (e) => { userAct(id, (e as CustomEvent<{ value: string }>).detail.value); });
  return bar;
}
function userAct(id: string, value: string): void {
  const u = USERS.get(id); if (!u) return;
  if (value === 'copy') { void copyText(u.text); kit.notify('Copied'); return; }
  if (value === 'edit') { VIEW.composer?.setValue(u.text); VIEW.composer?.focus(); }
}

type Part = readonly [key: string, sig: string, build: () => HTMLElement];
function place(t: HTMLElement, parts: readonly Part[]): void {
  const have = new Map<string, HTMLElement>();
  for (const c of [...t.children]) have.set((c as HTMLElement).dataset['part'] ?? '', c as HTMLElement);
  let prev: Element | null = null;
  for (const [key, sig, build] of parts) {
    let n = have.get(key);
    have.delete(key);
    if (!n || n.dataset['sig'] !== sig) { const fresh = build(); fresh.dataset['part'] = key; fresh.dataset['sig'] = sig; if (n) n.replaceWith(fresh); n = fresh; }
    const at: Element | null = prev ? prev.nextElementSibling : t.firstElementChild;
    if (at !== n) { if (prev) prev.after(n); else t.prepend(n); }
    prev = n;
  }
  for (const n of have.values()) n.remove();
}
const forms = () => data().forms;
const formState = (f: FormSpec): AskState => ASKS.get(f.id) ?? {};
const waitsOn = (a: AgentTurn): FormSpec[] => (a.forms ?? []).filter((f) => askShape(f) !== 'card' && isOpen(f, formState(f)));
export const waitingAsk = (): FormSpec | null => { for (const a of [...TURNS.values()].reverse()) { const f = waitsOn(a).filter((x) => askShape(x) === 'tool').pop(); if (f) return f; } return null; };
function answered(f: FormSpec, st: AskState): void {
  ASKS.set(f.id, { ...formState(f), at: clock(new Date()), ...st });
  redrawOf(f.id);
  VIEW.composer?.sync();
}
function answer(f: FormSpec, choice: string | null, note?: string): void {
  const names = f.schema.properties?.['choice']?.enum?.map(String) ?? [];
  const deny = choice === 'deny' || choice === null;
  const send = deny && !names.includes('deny') ? forms().cancel(f.id, note) : forms().submit(f.id, { values: askShape(f) === 'tool' ? { choice: deny ? 'deny' : choice } : {}, secrets: {} });
  send.then(() => { answered(f, { status: deny ? 'cancelled' : 'submitted', ...(choice ? { choice } : {}), ...(note ? { note } : {}) }); announce(deny ? 'Declined' : 'Allowed'); })
    .catch((e: unknown) => { say(e instanceof Error ? e.message : 'The answer was not delivered.'); });
}
export function declineWith(text: string): boolean {
  const f = waitingAsk();
  if (!f) return false;
  answer(f, 'deny', text);
  return true;
}
function wireAsk(node: HTMLElement, f: FormSpec): HTMLElement {
  if (!isOpen(f, formState(f))) return node;   node.addEventListener('ui:commit', () => { answer(f, askShape(f) === 'tool' ? 'once' : 'approve'); });
  node.addEventListener('click', (e) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-value]');
    if (!c || c.hasAttribute('data-hold') || c.getAttribute('aria-disabled') === 'true') return;
    answer(f, c.dataset['value'] ?? null);
  });
  node.addEventListener('keydown', (e) => { if ((e.key === 'Escape' || e.key === 'x') && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); answer(f, 'deny'); } });
  return node;
}
const FORM_STATE = { submitted: 'done', cancelled: 'cancelled', expired: 'expired' } as const;
function formCard(f: FormSpec): HTMLElement { const c = hostCard('form', f as unknown as Record<string, unknown>, { size: 'inline' }); c.dataset['formId'] = f.id; return c; }

function partsOf(a: AgentTurn): Part[] {
  const out: Part[] = [];
  const running = a.status === 'running', last = answeredModel(a.model), isLast = lastAgent() === a.id;
  const text = proseText(a.paragraphs, a.bullets);
  const said = (): void => {
    if (!text && !a.blank) return;
    out.push(['text', (running ? 'live' : 'done:' + text.length) + '|' + (VIEW.blank ?? '') + '|' + blanksIn(a.blank).map((x) => (x.answer ?? '') + '/' + (x.guess ?? '')).join() + '|' + last, () => {
      const outer = kit.bubble({ kind: 'agent', text: '', ...(last ? { brand: last } : { gutter: true }) });
      const b = outer.matches('[data-kit~="Bubble"]') ? outer : outer.querySelector<HTMLElement>('[data-kit~="Bubble"]') as HTMLElement;
      const split = splitAt(text, a.blank), md = text && !split ? prose(text) : null, q = a.blank && !split ? blankLine(a.blank, VIEW.blank) : '';
      b.replaceChildren(...(md ? [md] : (split ?? []).map((s) => (typeof s !== 'string' ? blankPara(blankLine(s, VIEW.blank)) : s ? prose(s) : null)).filter((x): x is HTMLElement => !!x)));
      if (q && !split) {
        const tail = md?.lastElementChild?.tagName === 'P' ? md.lastElementChild : null;
        if (tail) tail.insertAdjacentHTML('beforeend', ' <span class="ss-q" data-mark-context>' + q + '</span>'); else { const p = el('p', { class: 'ss-q', 'data-mark-context': '' }); p.innerHTML = q; b.append(p); }
      }
      if (b !== outer) kit.hoverBeside(answerActs(a.id), b);
      return outer;
    }]);
  };
  const log = (): void => {
    if (!a.steps.length) return;
    const line = workLine(a);
    out.push(['log', line + '|' + a.steps.length + '|' + a.status + '|' + (isLast ? data().details.output.get().length : 0), () => {
      const open = turnNode(a.id)?.querySelector('[data-part="log"]')?.hasAttribute('data-open') ?? false;
      const changes = isLast ? data().details.changes.get() : [];
      const counts = (path: string): readonly [number, number] | null => { const c = changes.find((x) => x[0] === path || x[0].endsWith('/' + path) || path.endsWith('/' + x[0])); return c ? [c[1], c[2]] : null; };
      const printed = isLast ? data().details.output.get() : [], env = data().details.environment.get();
      return kit.disclosure({ variant: 'worklog', summary: line, steps: stepRows(a, counts), open, ...(printed.length ? { after: kit.html.well({ kind: 'terminal', text: printed.join('\n'), path: base(env.cwd), branch: env.branch, label: 'Output', attrs: { 'data-output': '' } }) } : {}) });
    }]);
  };
  const tasks = (): void => {
    const todos = isLast ? data().details.todos.get() : [];
    if (!todos.length) return;
    out.push(['tasks', JSON.stringify([todos, running]), () => {
      const was = turnNode(a.id)?.querySelector<HTMLElement>('[data-part="tasks"]');
      const kept = was && was.dataset['ran'] === String(running) ? was.hasAttribute('data-open') : running;
      const card = kit.toolRow({ ...tasksCard(todos, running), open: kept });
      card.dataset['ran'] = String(running);
      return card;
    }]);
  };
  const council = a.council;
  if (council && showsBlock(council)) out.push(['council', JSON.stringify(council), () => councilBlock(council, { again: () => { askAgain(a.id); } })]);
  if (running) { said(); log(); tasks(); } else { log(); tasks(); said(); }
  if (a.status === 'stopped' && !a.failed && !a.steps.length) out.push(['stopped', '', () => kit.systemLine({ text: REPLY_STOPPED })]);
  if (council && council.phase === 'done' && council.members.length) out.push(['answers', JSON.stringify(council.members), () => {
    const open = turnNode(a.id)?.querySelector('[data-part="answers"]')?.hasAttribute('data-open') ?? false;
    return councilAnswers(council, open) as HTMLElement;
  }]);
  for (const f of a.forms ?? []) {
    if (askShape(f) !== 'tool') continue;
    const st = formState(f), status = st.status ?? f.resolved;
    if (status === 'expired' && !f.about) out.push(['ask:' + f.id, 'lapsed', () => kit.askCard(lapsedCard(f, last))]);
    else out.push(['tool:' + f.id, JSON.stringify([status ?? 'open', st.choice, st.at, st.note, st.stopped]), () => wireAsk(kit.toolRow(toolRow(f, last, st)), f)]);
  }
  if (a.children?.length) out.push(['children', 'children', () => childrenBlock(a.children ?? [], childHost())]);
  if (a.gate && !running) out.push(['gate', JSON.stringify([a.gate, isLast]), () => gateCard(a.gate as GateFail, isLast)]);
  const files = isLast && !running && (a.ship || a.kept?.length) ? data().details.changes.get() : [];
  if (files.length) out.push(['files', JSON.stringify(files), () => filesCard(files.map((c) => ({ path: c[0], add: c[1], del: c[2] })))]);
  const lost = a.unsaved;
  if (lost && !running) out.push(['unsaved', JSON.stringify(lost), () => kit.systemLine({ variant: 'error', icon: 'alert', text: unsavedWords(lost), attrs: { role: 'status', 'data-tip': lost.files.join(', ') } })]);
  const foot0 = footOf(a, footCan(a)), foot = foot0 && council?.phase === 'done' && council.members.length ? { ...foot0, ...councilFoot(council) } : foot0;
  if (foot) out.push(['foot', JSON.stringify(foot), () => {
    const f = kit.turnFoot(foot);
    f.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('.k7-foot__btn');
      if (!b || b.getAttribute('aria-disabled') === 'true') return;
      if (b.dataset['value'] === 'undo') undoTurn(a.id);
      if (b.dataset['value'] === 'edit') editFrom(a.id);
      if (b.dataset['value'] === 'fork') say('Forking from a turn is not in this build yet.');
    });
    return f;
  }]);
  for (const f of (a.forms ?? []).filter((x) => askShape(x) === 'approval')) {
    const st = formState(f);
    out.push(['ask:' + f.id, JSON.stringify([st.status ?? f.resolved ?? 'open', st.at]), () => wireAsk(kit.askCard(approvalCard(f, last, st)), f)]);
  }
  for (const q of blanksIn(a.blank)) out.push([q === a.blank ? 'blank' : 'blank:' + (q.id ?? ''), (VIEW.blank ?? '') + '|' + (q.guess ?? '') + '|' + (q.answer ?? ''), () => blankCard(q, { model: last, chosen: q.id ? q.answer ?? null : VIEW.blank, answer: (v) => { sessions().answerBlank(VIEW.current, v, q.id); }, reveal: (c) => { if (VIEW.scroll) revealClear(VIEW.scroll, c); } })]);
  const cards = (a.forms ?? []).filter((f) => askShape(f) === 'card');
  if (cards.length) out.push(['cards', cards.map((f) => f.id).join(), () => el('div', { class: 'ss-forms' }, cards.map(formCard))]);
  const st = statusOf(a, waitsOn(a).length > 0);
  if (st) out.push(['status', st.phrase + '|' + st.working + '|' + last, () => kit.statusLine({ kind: 'session', ...(last ? { model: last } : {}), phrase: st.phrase, working: st.working, ...(st.working ? { count: elapsed(a) } : {}) })]);
  return out;
}
const lastAgent = (): string | null => [...TURNS.keys()].pop() ?? null;
const elapsed = (a: AgentTurn): string => Math.max(0, Math.floor((Date.now() - (a.startedAt ?? Date.now())) / 1000)) + 's';
function filesCard(files: Array<{ path: string; add: number; del: number }>): HTMLElement {
  const c = kit.filesCard({ files, action: 'Open diff', actionAttrs: { 'data-action': 'view-diff' }, ...(files.length > 8 ? { fold: true, open: false } : {}) });
  c.querySelector('[data-files]')?.addEventListener('click', () => { openDiff(); });
  return c;
}
function retryLast(under: string | null = null): void {
  if (isRunning(VIEW.current)) return;
  const turns = conv().snapshot().turns, at = turns.findIndex((t) => t.id === under);
  const asked = turns.slice(0, at < 0 ? turns.length : at + 1).reverse().find((t): t is UserTurn => t.role === 'user');
  if (!asked) return;
  const gv = data().details.governance.get();
  sessions().send(VIEW.current, asked.text, { governed: gv.governed, smart: gv.smart, model: gv.model, assume: [], attachments: asked.attachments ?? [] });
}
function askAgain(turnId: string): void {
  if (isRunning(VIEW.current)) return;
  const snap = conv().snapshot().turns, i = snap.findIndex((t) => t.id === turnId);
  const asked = [...snap.slice(0, i)].reverse().find((t): t is UserTurn => t.role === 'user');
  const src = data().council;
  if (!asked) return;
  void src.prepare(VIEW.current).then((f) => src.arm(VIEW.current, f.choice)).then(() => {
    const gv = data().details.governance.get();
    sessions().send(VIEW.current, asked.text, { governed: gv.governed, smart: gv.smart, model: gv.model, assume: [], attachments: [] });
  }).catch((e: unknown) => { say(e instanceof Error ? e.message : 'The council could not be asked again.'); });
}
export const FIX_AND_RETRY = 'The gate failed. Fix what it found and ship the change again.';
function gateCard(g: GateFail, last: boolean): HTMLElement {
  const c = kit.filesCard({ files: g.files.map((path) => ({ path })), check: { title: 'Gate', word: 'failed', tone: 'red', ...(g.output.length ? { output: g.output.join('\n') } : {}), note: g.note }, ...(last ? { action: 'Fix and retry', actionAttrs: { 'data-action': 'fix-retry' } } : {}), attrs: { 'data-checks': g.checks.join(' ') || null } });
  c.querySelector('[data-files]')?.addEventListener('click', () => {
    if (isRunning(VIEW.current)) return;
    const gv = data().details.governance.get();
    sessions().send(VIEW.current, FIX_AND_RETRY, { governed: gv.governed, smart: gv.smart, model: gv.model, assume: [], attachments: [] });
  });
  return c;
}
const turnText = (id: string): string => { const b = turnNode(id)?.querySelector<HTMLElement>('[data-part="text"] [data-kit~="Bubble"], [data-part="text"][data-kit~="Bubble"]'); return b ? mdOf(b) : ''; };

function answerActs(id: string): HTMLElement {
  const bar = kit.hoverBar({ label: 'Actions on this answer', actions: [{ value: 'copy', icon: 'copy', label: 'Copy this answer', tip: 'Copy' }, { value: 'more', icon: 'more', label: 'More for this answer', tip: 'More', menu: true }] });
  bar.addEventListener('ui:act', (e) => {
    const d = (e as CustomEvent<{ value: string; el: HTMLElement }>).detail;
    if (d.value === 'copy') { answerAct(id, 'text'); return; }
    kit.openMenu(d.el, { label: 'More', place: 'below', align: 'start', attrs: v7Attrs(), entries: answerMore(id), onSelect: (v) => { answerAct(id, String(v)); } });
  });
  return bar;
}
function answerMore(id: string): Array<{ label: string; value: string; icon?: string }> {
  const last = [...TURNS.keys()].at(-1) === id && !isRunning(VIEW.current) && conv().snapshot().turns.some((t) => t.role === 'user');
  return [{ label: 'Copy text', icon: 'copy', value: 'text' }, { label: 'Copy as Markdown', icon: 'copy', value: 'md' }, ...(last ? [{ label: 'Retry', value: 'retry' }] : [])];
}
function answerAct(id: string, value: string): void {
  if (value === 'text') { const b = turnNode(id)?.querySelector<HTMLElement>('[data-part="text"] [data-kit~="Bubble"]'); void copyText((b?.innerText ?? b?.textContent ?? '').trim()); kit.notify('Copied'); return; }
  if (value === 'md') { const t = TURNS.get(id); void copyText(t ? proseText(t.paragraphs, t.bullets) : ''); kit.notify('Copied'); return; }
  if (value === 'retry') retryLast();
}
function openTurnMenu(t: HTMLElement): boolean {
  const id = t.dataset['turnId'] ?? '';
  const user = t.dataset['turn'] === 'user';
  if (!user && !t.querySelector('[data-part="text"] [data-kit~="HoverBar"]')) return false;
  const entries = user ? [{ label: 'Copy', icon: 'copy', value: 'copy' }, { label: 'Edit as a new message', icon: 'pen', value: 'edit' }] : answerMore(id);
  const anchor = t.querySelector<HTMLElement>(user ? '[data-kit~="Bubble"]' : '[data-part="text"] [data-kit~="Bubble"]') ?? t;
  kit.openMenu(anchor, { label: user ? 'Your message' : 'This answer', place: 'below', align: user ? 'end' : 'start', attrs: v7Attrs(), entries, onSelect: (v) => { if (user) userAct(id, String(v)); else answerAct(id, String(v)); } });
  return true;
}

function drawAgent(id: string): void {
  const a = TURNS.get(id); if (!a) return;
  let t = turnNode(id);
  if (!t) { t = turnEl('agent', id, sayTurn(a)); (VIEW.col as HTMLElement).append(t); }
  t.setAttribute('aria-label', sayTurn(a));
  t.toggleAttribute('aria-busy', a.status === 'running');
  t.dataset['answered'] = answeredModel(a.model);
  t.toggleAttribute('data-ungoverned', !!a.ungoverned);
  place(t, partsOf(a));
  ticking(a);
}
function ticking(a: AgentTurn): void {
  const on = a.status === 'running';
  if (on && !CLOCKS.has(a.id)) CLOCKS.set(a.id, window.setInterval(() => { const now = TURNS.get(a.id), c = turnNode(a.id)?.querySelector('.k7-status__count'); if (now && c) c.textContent = elapsed(now); tickCountdowns(turnNode(a.id)); }, 1000));
  if (!on && CLOCKS.has(a.id)) { clearInterval(CLOCKS.get(a.id)); CLOCKS.delete(a.id); }
}
function streamText(a: AgentTurn): void {
  const md = turnNode(a.id)?.querySelector<HTMLElement>('[data-part="text"] .ui-md, [data-part="text"] [data-kit~="Bubble"] > :first-child');
  if (!md || !md.classList.contains('ui-md')) { drawAgent(a.id); return; }
  for (const d of markdown.stream(md, proseText(a.paragraphs), {}).slice(0, -1)) void resolvePaths(d, roots());
}
function redrawOf(formId: string): void { for (const a of TURNS.values()) if (a.forms?.some((f) => f.id === formId)) drawAgent(a.id); }

function footCan(a: AgentTurn): Parameters<typeof footOf>[1] {
  const c = controls();
  let n = 0;
  for (const t of TURNS.values()) { n += t.kept?.length ?? 0; if (t.id === a.id) break; }
  const avail = c?.capabilities.get().session.rewind;
  return { checkpoint: a.kept?.length ? n : 0, undo: c && avail && a.kept?.length ? (avail.ok ? { ok: true } : { ok: false, why: avail.why }) : null, edit: later('turn-edit'), fork: later('turn-fork') };
}
function undoTurn(id: string): void {
  const first = TURNS.get(id)?.kept?.[0], prev = first ? controls()?.before(VIEW.current, first) : undefined;
  if (prev === undefined) { say('This change was not found.'); return; }
  void openRewind(prev, prev ? 'Rewind files to before this turn' : REWIND_BASE);
}
function editFrom(id: string): void {
  const before = turnNode(id)?.previousElementSibling as HTMLElement | null;
  const u = before ? USERS.get(before.dataset['turnId'] ?? '') : undefined;
  if (u) { VIEW.composer?.setValue(u.text); VIEW.composer?.focus(); }
}
const syncFeet = (): void => { for (const id of TURNS.keys()) drawAgent(id); };
function placeLine(col: HTMLElement, l: ThreadLine): void {
  col.querySelector('.ss-s0-line[data-line-id="' + l.id + '"]')?.remove();
  const unsent = l.kind === 'failed' ? l.unsent : undefined, again = (): void => { if (!unsent || !sessions().resend?.(VIEW.current, unsent)) retryLast(l.afterTurn); };
  const node = lineEl(l, (ship) => { void undoRewind(ship); }, () => { void openFolder().then((chosen) => { if (chosen && unsent) again(); }); }, again, (a) => { openCarefulFor(a, 'above'); }, () => { emit('hx:open-settings', { section: 'models', from: 'no-model' }); });
  const after = l.afterTurn ? col.querySelector<HTMLElement>('[data-turn-id="' + l.afterTurn + '"]') : null;
  if (!after) { if (l.afterTurn) col.append(node); else (col.querySelector('.k7-time') ?? col).after(node); if (!node.isConnected) col.prepend(node); return; }
  let at: Element = after;
  while (at.nextElementSibling?.classList.contains('ss-s0-line')) at = at.nextElementSibling;
  at.after(node);
}
let sheet: RewindSheet | null = null;
async function openRewind(shipId: string | null, title: string): Promise<void> {
  const c = controls(), id = VIEW.current;
  if (!c) return;
  sheet?.close();
  const head = c.head(id) ?? undefined;
  const plan = await c.rewind(id, shipId, { dryRun: true, ...(head ? { expectHead: head } : {}) });
  sheet = rewindSheet(plan, title, {
    onConfirm: () => {
      void c.rewind(id, shipId, head ? { expectHead: head } : {}).then((r) => {
        sheet?.close();
        if (r.status === 'refused') { sheet = rewindSheet(r, title, { onConfirm: () => undefined }); showSheet(sheet); }
        else { announce('Files rewound'); syncFeet(); }
      });
    },
    closed: () => { sheet = null; }
  });
  showSheet(sheet);
}
async function undoRewind(shipId: string): Promise<void> {
  const c = controls(), id = VIEW.current;
  if (!c) return;
  const head = c.head(id) ?? undefined;
  const r = await c.rewind(id, shipId, head ? { expectHead: head } : {});
  if (r.status === 'refused') { sheet?.close(); sheet = rewindSheet(r, 'Undo the rewind', { onConfirm: () => undefined }); showSheet(sheet); }
  else { announce('Rewind undone'); syncFeet(); }
}

let stopWatch: (() => void) | null = null;
let NEW: NewScreen | null = null;
export const isDraft = (id: string): boolean => !!controls() && !!sessions().list.get().find((s) => s.id === id)?.draft && !sessions().conversation(id).snapshot().turns.length;
function showNew(): boolean {
  if (!controls() || !NEW) return false;
  const was = NEW.shown;
  NEW.show(launchView());
  if (!was) emit('hx:details', { tab: 'session' });
  stopWatch?.();
  const input = NEW.input(), canvas = VIEW.root?.querySelector<HTMLElement>('.ss-new__canvas');
  if (input && canvas) stopWatch = watchTyping(canvas, input);
  return true;
}
function hideNew(): void { const was = !!NEW?.shown; NEW?.hide(); stopWatch?.(); stopWatch = null; if (was) emit('hx:details', { tab: 'session' }); }
export const sessionHasDetails = (): boolean => {
  if (NEW?.shown || !VIEW.current) return false;
  const s = sessions().list.get().find((x) => x.id === VIEW.current);
  return !!s && !(s.draft && !sessions().conversation(s.id).snapshot().turns.length);
};
export function redrawCanvas(): void { if (NEW?.shown) showNew(); }

const openBlankOf = (turns: readonly Turn[]): boolean => turns.some((t) => t.role === 'assistant' && !!t.blank && !t.blank.answer);
export const sessionNeedsYou = (id: string): boolean => openBlankOf(sessions().conversation(id).snapshot().turns);
const timeOf = (at: string): string => (/^\d{1,2}:\d{2}$/.test(at) ? 'Today ' + at : at);
const running = (): boolean => [...TURNS.values()].some((a) => a.status === 'running');
function working(): void { const r = running(); VIEW.composer?.setRunning(r); VIEW.composer?.sync(); surface.onWorking?.(r); }

let unsubConv: (() => void) | null = null;
const DRAFTS = new Map<string, string>();
let draftOf: string | null = null;
function swapDraft(): void {
  const c = VIEW.composer, id = VIEW.current;
  if (!c || id === draftOf) return;
  if (draftOf === null) { draftOf = id; return; }
  const was = c.swap(DRAFTS.get(id) ?? '');
  if (draftOf !== null) { if (was) DRAFTS.set(draftOf, was); else DRAFTS.delete(draftOf); }
  DRAFTS.delete(id);
  draftOf = id;
}
export function renderConversation(): void {
  if (VIEW.end) VIEW.end.redraw(drawConversation); else drawConversation();
}
function drawConversation(): void {
  swapDraft();
  const col = VIEW.col as HTMLElement; col.replaceChildren();
  for (const t of CLOCKS.values()) clearInterval(t);
  CLOCKS.clear(); TURNS.clear(); USERS.clear();
  resetChildren();
  unsubConv?.();
  const c = conv(), snap = c.snapshot().turns;
  const withBlank = snap.find((t): t is AgentTurn => t.role === 'assistant' && !!t.blank);
  VIEW.blank = withBlank?.blank?.answer ?? null;
  const launch = !snap.length && showNew();
  if (!launch) hideNew();
  if (!launch && !snap.length) {
    const s = sessions().list.get().find((x) => x.id === VIEW.current);
    col.append(kit.emptyState({ text: s?.project ? 'What should change in ' + s.project + '?' : 'What should change?' }));
  }
  const first = snap.find((t): t is UserTurn => t.role === 'user');
  if (first?.at) col.append(kit.timeSeparator({ text: timeOf(first.at) }));
  for (const t of snap) {
    if (t.role === 'user') { col.append(userTurn(t)); continue; }
    TURNS.set(t.id, { ...t });
  }
  for (const id of TURNS.keys()) { const u = snap[snap.findIndex((x) => x.id === id) - 1]; drawAgent(id); const n = turnNode(id), before = u ? turnNode(u.id) : null; if (n && before && before.nextElementSibling !== n) before.after(n); }
  for (const l of c.snapshot().lines ?? []) placeLine(col, l);
  working();
  syncDividers(col);
  rove(lastTurn());
  reportAttention();
  unsubConv = c.subscribe(onConversationEvent);
  surface.onConversation?.(VIEW.current);
}
function change(id: string, fn: (a: AgentTurn) => AgentTurn | void): void {
  const a = TURNS.get(id); if (!a) return;
  TURNS.set(id, fn(a) ?? a);
  drawAgent(id);
  grown();
}
function onConversationEvent(ev: ConversationEvent): void {
  const col = VIEW.col; if (!col) return;
  if (ev.type === 'turn-added') {
    col.querySelector('.k7-empty')?.remove();
    if (!col.querySelector('.k7-time') && ev.turn.role === 'user') col.prepend(kit.timeSeparator({ text: timeOf(ev.turn.at) }));
    hideNew(); changed();
    if (ev.turn.role === 'user') { col.append(userTurn(ev.turn)); VIEW.end?.toEnd(); return; }
    const prev = lastAgent();
    TURNS.set(ev.turn.id, { ...ev.turn });
    if (prev) drawAgent(prev);
    drawAgent(ev.turn.id);
    working(); syncDividers(col); grown();
  } else if (ev.type === 'step-added') change(ev.turnId, (a) => (a.steps.includes(ev.step) ? a : { ...a, steps: [...a.steps, ev.step], stepCount: Math.max(a.stepCount, a.steps.length + 1) }));
  else if (ev.type === 'step-settled') change(ev.turnId, (a) => ({ ...a, steps: a.steps.map((s, i) => (i === ev.at ? ev.step : s)) }));
  else if (ev.type === 'turn-text') {
    const a = TURNS.get(ev.turnId); if (!a) return;
    const fresh = !a.paragraphs.length;
    TURNS.set(a.id, { ...a, paragraphs: ev.paragraphs });
    if (fresh) drawAgent(a.id); else streamText(TURNS.get(a.id) as AgentTurn);
    grown();
  } else if (ev.type === 'reset') renderConversation();
  else if (ev.type === 'blank-opened') { change(ev.turnId, (a) => ({ ...a, blank: ev.blank })); VIEW.blank = ev.blank.answer ?? null; reportAttention(); VIEW.composer?.sync(); }
  else if (ev.type === 'form-opened') { change(ev.turnId, (a) => ({ ...a, forms: [...(a.forms ?? []).filter((f) => f.id !== ev.form.id), ev.form] })); VIEW.composer?.sync(); reportAttention(); }
  else if (ev.type === 'form-resolved') resolveForm(ev.formId, ev.status, ev.stopped);
  else if (ev.type === 'child-updated') { change(ev.turnId, (a) => ({ ...a, children: [...(a.children ?? []).filter((c) => c.id !== ev.child.id), ev.child] })); upsertChild(ev.turnId, ev.child, childHost()); }
  else if (ev.type === 'turn-retrying') change(ev.turnId, (a) => ({ ...a, retrying: ev.on }));
  else if (ev.type === 'turn-model') { change(ev.turnId, (a) => ({ ...a, model: ev.model })); syncDividers(col); }
  else if (ev.type === 'council') change(ev.turnId, (a) => ({ ...a, council: ev.council }));
  else if (ev.type === 'turn-finished') {
    change(ev.turnId, (a) => ({ ...a, status: ev.stopped ? 'stopped' : 'done', failed: ev.failed, refused: ev.refused, time: ev.time, cost: ev.cost, stepCount: ev.stepCount, paragraphs: ev.paragraphs, ...(ev.model ? { model: ev.model } : {}), ...(ev.why ? { why: ev.why } : {}) }));
    working(); syncDividers(col); rove(turnNode(ev.turnId) ?? undefined);
    announce(ev.failed ? 'The turn failed' : ev.stopped ? 'Stopped' : 'Answer ready');
  } else if (ev.type === 'line') { placeLine(col, ev.line); syncDividers(col); }
  else if (ev.type === 'turn-kept') change(ev.turnId, (a) => ({ ...a, kept: ev.kept }));
  else if (ev.type === 'turn-unsaved') change(ev.turnId, (a) => ({ ...a, unsaved: ev.unsaved }));
  else if (ev.type === 'turn-gate') change(ev.turnId, (a) => ({ ...a, gate: ev.gate ?? undefined }));
  else if (ev.type === 'blank-answered') {
    VIEW.blank = ev.answer; changed();
    change(ev.turnId, (a) => (a.blank?.id ? { ...a, blank: { ...a.blank, answer: ev.answer } } : undefined)); reportAttention(); VIEW.composer?.sync();
  }
}
function resolveForm(formId: string, status: FormStatus, stopped = false): void {
  if (!ASKS.get(formId)?.status) ASKS.set(formId, { ...ASKS.get(formId), status, at: clock(new Date()), ...(stopped ? { stopped } : {}) });
  redrawOf(formId);
  for (const c of VIEW.col?.querySelectorAll<HTMLElement & { update(p: Record<string, unknown>): unknown; state: string }>('hx-card[data-kind="form"]') ?? []) {
    if ((c as unknown as { data: { id?: string } }).data.id === formId && c.state !== FORM_STATE[status]) c.update({ state: FORM_STATE[status] });
  }
  VIEW.composer?.sync(); reportAttention();
}

function onTurnKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  const t = target.closest<HTMLElement>('[data-hx-turn]');
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!t || mod || e.altKey) return;
  const self = target === t, key = e.key;
  if (!self && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || !/^[jkcedbo]$/.test(key))) return;
  const list = turnsEls(), i = list.indexOf(t), id = t.dataset['turnId'] ?? '';
  const go = (n: number): void => { e.preventDefault(); rove(list[Math.max(0, Math.min(list.length - 1, n))], true); };
  const user = USERS.get(id);
  if (key === 'ArrowDown' || key === 'j') return go(i + 1);
  if (key === 'ArrowUp' || key === 'k') return go(i - 1);
  if (key === 'Home') return go(0);
  if (key === 'End' || (key === 'G' && e.shiftKey)) return go(list.length - 1);
  if (key === 'Enter' || key === 'o') { const d = t.querySelector<HTMLElement>('.k7-disc__sum'); if (d) { e.preventDefault(); d.click(); } return; }
  if (key === 'c') { e.preventDefault(); void copyText(user ? '> ' + user.text : turnText(id) || t.innerText); kit.notify('Copied'); return; }
  if (key === 'e' && user) { e.preventDefault(); VIEW.composer?.setValue(user.text); VIEW.composer?.focus(); return; }
  if (key === 'd') { e.preventDefault(); openDiff(); return; }
  if (self && (key === 'ContextMenu' || (key === 'F10' && e.shiftKey))) { if (openTurnMenu(t)) e.preventDefault(); return; }
  if (self && key === 'ArrowRight') { const first = t.querySelector<HTMLElement>('[data-kit~="HoverBar"] [data-act]'); if (first) { e.preventDefault(); first.focus(); } return; }
  if (key === 'b') { const b = t.querySelector<HTMLElement>('[data-blank] [data-kit~="Chip"]'); if (b) { e.preventDefault(); b.focus(); } }
}

let FIND: { bar: HTMLElement; clear(): void } | null = null;
function closeFind(focusTurn = true): void {
  if (!FIND) return;
  FIND.clear(); FIND.bar.remove(); FIND = null;
  if (focusTurn) { const t = turnsEls().find((x) => x.tabIndex === 0) ?? lastTurn(); t?.focus({ preventScroll: true }); }
}
function openFind(): boolean {
  if (!VIEW.col || !VIEW.root) return false;
  if (FIND) { FIND.bar.querySelector<HTMLInputElement>('input')?.select(); return true; }
  const bar = kit.findBar({ id: 'ss-find', attrs: v7Attrs() });
  bar.classList.add('ss-find');
  asV7(bar);
  const input = bar.querySelector('input') as HTMLInputElement, count = bar.querySelector('.k7-find__count') as HTMLElement;
  let hits: Range[] = [], at = -1;
  const paint = (): void => { wash('k7-find', hits); wash('k7-find-now', hits[at] ? [hits[at] as Range] : []); };
  const tell = (): void => { const q = input.value.trim(); count.textContent = !q ? '' : hits.length ? (at + 1) + ' of ' + hits.length : 'No matches'; count.toggleAttribute('data-none', !!q && !hits.length); };
  const go = (dir: number): void => {
    if (!hits.length) { tell(); paint(); return; }
    at = (at + dir + hits.length) % hits.length;
    const r = hits[at] as Range, turn = (r.startContainer.parentElement as HTMLElement | null)?.closest<HTMLElement>('[data-hx-turn]');
    if (turn) rove(turn);
    (r.startContainer.parentElement as HTMLElement | null)?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
    tell(); paint();
  };
  const run = (): void => { hits = findRanges(VIEW.col as HTMLElement, input.value.trim()); at = -1; go(1); };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); return; }
    if (e.key === 'Enter' && e.altKey) { e.preventDefault(); const t = turnsEls().find((x) => x.tabIndex === 0); closeFind(false); t?.focus(); return; }
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1); }
  });
  bar.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-find]'); if (!b) return;
    if (b.dataset['find'] === 'close') closeFind(); else { go(b.dataset['find'] === 'prev' ? -1 : 1); input.focus(); }
  });
  bar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closeFind(); } });
  FIND = { bar, clear: () => { wash('k7-find', []); wash('k7-find-now', []); } };
  VIEW.root.append(bar);
  input.focus();
  return true;
}

function placeRow(node: HTMLElement, o: { quiet: boolean }): void {
  if (!VIEW.col) return;
  VIEW.col.append(node);
  if (o.quiet) VIEW.end?.grew(); else VIEW.end?.toEnd();
}

const NOTHING_OPEN = 'Sessions';
const noFolder = (s: SessionSummary | undefined): boolean => !!controls() && (!s || isDraft(s.id)) && launchView().folder === null;
const titleOf = (s: SessionSummary | undefined): { title: string; project: string; tab: 'session'; sub: string } => ({ title: noFolder(s) ? NOTHING_OPEN : s?.title ?? (controls() ? 'New session' : ''), project: s?.project ?? '', tab: 'session', sub: s && !isDraft(s.id) ? s.branch ?? '' : '' });
const openSession = (): SessionSummary | undefined => sessions().list.get().find((x) => x.id === VIEW.current);
export function selectSession(id: string, opts: { quiet?: boolean; focus?: boolean } = {}): void {
  const other = VIEW.current !== id;
  VIEW.current = id;
  closeFind(false);
  data().details.follow(id);
  if (VIEW.col) { if (other) VIEW.below?.news(null); renderConversation(); if (other) VIEW.end?.toEnd(); }
  const s = sessions().list.get().find((x) => x.id === id);
  if (!opts.quiet) emit('hx:session-select', { id, from: 'list', title: s ? s.title : '', project: s ? s.project : '' });
  emit('hx:title', titleOf(s));
  changed();
  if (opts.focus) { if (NEW?.shown) NEW.focus(); else VIEW.composer?.focus(); }
}
export function newSession(project?: string): void {
  const cur = sessions().list.get().find((s) => s.id === VIEW.current);
  const s = sessions().create(project || (cur ? cur.project : '') || (data().info.live ? '' : 'billing-api'));
  if (cur && !isDraft(cur.id)) VIEW.from = cur.id;
  selectSession(s.id, { focus: true });
}
export function toConversation(): void { const t = turnsEls().find((x) => x.tabIndex === 0) ?? lastTurn(); if (t) rove(t, true); }

export function mountView(root: HTMLElement): void {
  VIEW.root = root;
  ASKS.clear();
  root.classList.add('ss-view');
  const frame = kit.scrollFrame({ class: 'ss-frame', foot: 'calc(var(--ss-comp-h, 68px) + var(--hx-dock-space, 0px) + var(--composer-bottom))', attrs: { class: 'ss-scroll' } }), scroller = (VIEW.scroll = kit.frameScroller(frame) as HTMLElement);
  VIEW.col = el('div', { class: 'ss-col', role: 'log', 'aria-label': 'Conversation' });
  scroller.append(VIEW.col);
  root.replaceChildren(frame);
  VIEW.col.addEventListener('keydown', onTurnKey);
  VIEW.col.addEventListener('contextmenu', (e) => { const t = (e.target as Element).closest<HTMLElement>('[data-hx-turn]'); if (t && !(e.target as Element).closest('a, input, textarea, [contenteditable="true"]') && openTurnMenu(t)) e.preventDefault(); });
  VIEW.end?.disconnect();
  const end = VIEW.end = followEnd(scroller, VIEW.col, { changed: () => { VIEW.below?.sync(); } });
  VIEW.below = belowPointer({ scroll: scroller, end: () => end, then: () => { VIEW.composer?.focus(); } });
  keepPlace(scroller, { hold: () => end.following() });
  wireRefs(VIEW.col, { bot: () => null });
  VIEW.col.addEventListener('focusin', (e) => { const t = (e.target as Element).closest<HTMLElement>('[data-hx-turn]'); if (t && e.target === t) rove(t); });
  followEngine(() => VIEW.col);
  const first = sessions().list.get()[0];
  if (first) VIEW.current = first.id;
  if (first && isDraft(first.id)) VIEW.from = sessions().list.get().find((x) => !isDraft(x.id))?.id ?? null;
  changed();
  provideDetails('session', sessionHasDetails);
  sessions().list.subscribe(() => { emit('hx:details', { tab: 'session' }); });
  data().details.follow(VIEW.current);
  NEW = mountNew(root, {
    actions: {
      folder: () => { void openFolder(); },
      model: (a) => { if (data().details.choices.get().length) openModel(a); else emit('hx:open-settings', { section: 'models', from: 'no-model' }); },
      signin: (lab) => { emit('hx:open-settings', { section: 'models', from: 'no-model', ...(lab ? { find: lab } : {}) }); },
      effort: (a) => { openEffort(a); },
      careful: (a) => { openCarefulFor(a, 'below'); },
      open: (id) => { selectSession(id, { focus: true }); }
    },
    redraw: () => { if (NEW?.shown) NEW.show(launchView()); },
    send: (text, background) => {
      if (controls() && launchView().folder === null) { void openFolder(); return false; }
      const g = data().details.governance.get();
      sessions().send(VIEW.current, text, { governed: g.governed, smart: g.smart, model: g.model, assume: [], attachments: [] });
      if (background) newSession();
    }
  });
  data().details.governance.subscribe(() => { redrawCanvas(); });
  const host = el('div', { class: 'ss-composer' });
  const band = el('div', { class: 'ss-strip', hidden: true });
  const slot = el('div', { class: 'ss-composer__slot' });
  host.append(VIEW.below.el, band, slot);
  root.append(host);
  const c = VIEW.composer = sessionComposer(slot, {
    draft: sessions().draft(), sessionId: () => VIEW.current,
    waits: () => (waitingAsk() ? 'decline' : sessions().blankToAnswer?.(VIEW.current) ? 'answer' : ''),
    after: () => { const last = conv().snapshot().turns.at(-1); return !!last && last.role === 'assistant' && last.status !== 'running' && !last.gate; },
    send: (text, meta) => {
      const blank = sessions().blankToAnswer?.(VIEW.current); if (!declineWith(text) && blank) { sessions().answerBlank(VIEW.current, text, blank); return; }
      setTimeout(() => { const g = data().details.governance.get(); sessions().send(VIEW.current, text, { governed: g.governed, smart: g.smart, model: g.model, ...meta }); }, 0);
    },
    stop: () => { sessions().stop(VIEW.current); },
    lastMessage: () => [...USERS.values()].pop()?.text ?? null
  });
  renderConversation();
  surface.band = band; surface.place = placeRow; surface.redrawLine = () => { c.redrawLine(); };
  surface.onConversation?.(VIEW.current);
  followZone(host, () => root, '--ss-comp-h', () => { VIEW.end?.grew(); })();
  requestAnimationFrame(() => c.focus());
  const c0 = controls();
  if (c0) { c0.capabilities.subscribe(() => { syncFeet(); redrawCanvas(); }); c0.launch.subscribe(() => { redrawCanvas(); if (NEW?.shown) emit('hx:title', titleOf(openSession())); }); }
  for (const w of [data().details.changes, data().details.todos, data().details.output]) (w as { subscribe(fn: () => void): unknown }).subscribe(() => { const id = lastAgent(); if (id) drawAgent(id); });
  provide('stop', (d) => { if (d.tab !== 'session' || !isRunning(VIEW.current)) return false; sessions().stop(VIEW.current); return true; });
  provide('find', (d) => (d.tab === 'session' ? openFind() : false));
  on('hx:nav', (d) => {
    if (d.region !== 'messages') return;
    const list = turnsEls(); const t = d.action === 'last' ? list[list.length - 1] : list[0];
    if (t) rove(t, true);
  });
  on('hx:new-session', (d) => newSession(d.project));
  on('hx:session-select', (d) => { if (d.id && d.from !== 'list' && d.id !== VIEW.current && sessions().list.get().some((x) => x.id === d.id)) selectSession(d.id, { quiet: true }); });
  emit('hx:title', titleOf(openSession()));
}
