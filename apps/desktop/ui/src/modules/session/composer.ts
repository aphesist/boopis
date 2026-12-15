/* The session's composer: the kit's one-row Composer with the session's line under it, as boards S20 and S05 B draw it
   (docs/design/v7/boards: sessiontab.js `comp`, `underSess`).

   The line says how the session runs, each item its own control: how careful (the S0 scale's menu, alt+G), the branch, the model
   that answers next with its effort (the "who answers next" menu, alt+M, which holds the effort's levels too; alt+S turns Smart on or
   off; a change of either while the session runs leaves its line in the thread, S33), and at the end how full the
   context is and what the session has spent. The quick menu (a press on the line, or "+") turns items off (S05 B); where the line has
   no room (under 900 wide) the branch and the context fold into it first, and it says what they hold. "+" opens the add
   menu: attach a file or a folder (each a chip in the text, sent with the message), mention a file, start a command. "@" names the
   file or a bot, "/" a command and "$" a skill (triggers.ts, QA B4); a model named in the text still answers that message only (ADR-0036). The words the text is read by carry the kit's Mark (feedforward): a press on one,
   or alt ArrowDown in it, opens what it is read as. While a change waits for your answer, what you type declines it with those
   words (S09). Stop is the composer's own button while a turn runs. */
import { emit, on } from '../../core/bus';
import { LINE_ITEMS, LINE_NAMES, loadFeedforward, loadLineHidden, readsHere, saveLineHidden } from '../../core/settings';
import type { LineItemId } from '../../core/settings';
import { announce, esc, kit, markHTML, modelMark } from '@boopis/ui';
import type { LineItem } from '@boopis/ui';
import { data } from '../../data';
import type { Attached, GovernanceState, ModelChoice, SendMeta } from '../../data';
import { CAREFUL } from '../../data';
import { bestMention, mentionName, routeMentions } from '../../data/mentions';
import { composerFiles, dictate, later, micUnavailable, micTool, voiceNeedsSetup, voiceTool } from '../chat/compose';
import { costAssume, makeReader } from './feedforward';
import { COUNCIL_VALUE, openCouncilForm } from './council';
import { FOOT_GOVERNED, FOOT_UNGOVERNED, SETTINGS_VALUE, SMART_VALUE, currentChoice, governedUnavailableEntries, modelEntries, smartPreview } from './model-menu';
import { launchView, openCarefulFor } from './launch';
import { kTokens } from './shared';
import { say, v7Attrs } from './s0';
import { surface } from '../mods/surfaces';
import { wireTriggers } from './triggers';

export { SMART_VALUE };
/** an entry of the kit's Menu */
type MenuEntry = Parameters<typeof kit.html.menu>[0]['entries'][number];
const gov = (): GovernanceState => data().details.governance.get();
const called = (m: string): string => modelMark.called(m);

/** the one way the session changes governance: the provider owns the state, the UI announces the change */
export function setGovernance(patch: Partial<Pick<GovernanceState, 'governed' | 'smart' | 'model' | 'cap'>>): void {
  const why = data().details.setGovernance(patch);
  if (why) say(why);
  const g = gov();
  emit('hx:governance', { governed: g.governed, smart: g.smart, model: g.model, cap: g.cap });
}

export interface SessionComposer {
  el: HTMLElement; readonly input: HTMLElement | null; readonly value: string;
  setValue(t: string): void; focus(): void; setRunning(on: boolean): void;
  /** the line, the placeholder and whether a typed message has somewhere to go, read again */ sync(): void;
  /** the line alone, again (a mod's status changed: it joins the line, 2b) */ redrawLine(): void;
  /** put another session's draft in the text (its chips with it) and give back the one that was there (QA D2: drafts are per session) */
  swap(html: string): string;
}
export interface SessionComposerOpts {
  draft: string; sessionId(): string;
  /** a change waits for your answer: typing declines it with feedback */ waits(): boolean;
  /** the last turn ended: the next message is a follow-up */ after(): boolean;
  send(text: string, meta: Pick<SendMeta, 'assume' | 'attachments' | 'feedforward'>): void; stop(): void;
  /** your last message, for ArrowUp in an empty composer */ lastMessage(): string | null;
}
/** how full the context is, as the line's five ticks */
export const contextTicks = (used: number, total: number): number => (total > 0 ? Math.max(0, Math.min(5, Math.ceil((used / total) * 5))) : 0);

/** the line's items for the state the providers hold now (pure but for the reads): what S20 draws, less what the quick menu turned off */
export function lineItems(o: { text: string; attachments: number; sessionId: string; hidden: readonly LineItemId[] }): LineItem[] {
  const G = gov(), controls = data().sessionControls, d = data().details;
  const items: Array<readonly [LineItemId, LineItem]> = [];
  if (controls) {
    const step = controls.launch.get().careful;
    items.push(['careful', { label: 'How careful', value: CAREFUL[step].name, icon: 'shield', plain: true, attrs: { 'data-line': 'careful', 'data-step': step, 'data-tip': 'How careful: ' + CAREFUL[step].meaning, 'data-kbd': 'alt+G', 'aria-haspopup': 'menu' } }]);
  }
  const branch = d.environment.get().branch;
  if (branch) items.push(['branch', { label: 'Branch', value: branch, icon: 'fork', mono: true, plain: true, still: true, fold: true, attrs: { 'data-line': 'branch' } }]);
  /* who answers next: a model's mark and name, Smart (with what it would pick for the text being typed), or a council */
  const choices = d.choices.get();
  const prev = G.smart ? smartPreview(choices, { text: o.text, attachments: o.attachments }) : null;
  const armed = data().council.armed(o.sessionId), asking = armed?.members.length ?? G.council ?? 0;
  const name = asking ? 'Council of ' + asking : G.smart ? (prev ? 'Smart: ' + (called(prev.choice.model) || prev.choice.model) : 'Smart') : modelMark.short(G.model) || G.model || 'Choose a model';
  const tip = G.smart ? 'Smart picks the model for each message' + (prev ? ': ' + prev.reason : '') : 'Who answers next';
  const effort = controls && controls.capabilities.get().launch.efforts.length ? launchView().effortTicks : null;
  items.push(['model', {
    label: 'Who answers next', value: name, plain: true, ...(asking ? { icon: 'bots' } : G.smart || !G.model ? { icon: 'spark' } : { model: G.model }), ...(effort !== null && !asking ? { ticks: effort } : {}),
    attrs: { 'data-line': 'model', 'data-tip': tip, 'data-kbd': 'alt+M', 'aria-haspopup': 'menu' }
  }]);
  const ctx = d.context.get();
  if (ctx.total > 0) items.push(['context', { label: 'Context', value: kTokens(ctx.used) + ' / ' + kTokens(ctx.total), mono: true, end: true, fold: true, ticks: contextTicks(ctx.used, ctx.total), attrs: { 'data-line': 'context' } }]);
  if (G.spent) items.push(['cost', { label: 'Cost', value: G.governed && G.cap ? G.spent + ' of ' + G.cap : G.spent, mono: true, end: true, attrs: { 'data-line': 'cost' } }]);
  return items.filter(([id]) => !o.hidden.includes(id)).map(([, item]) => item);
}
/** the "who answers next" list (model-menu.ts) as the kit's option Menu (board S19's rows): Automatic first, a council where one can sit,
    then every model by provider, each with what it is on a second line; the effort's levels under them */
export function modelMenu(o: { current: string; governed: boolean; smart: boolean; sessionId: string }): MenuEntry[] {
  const choices = data().details.choices.get();
  const now = o.smart ? SMART_VALUE : currentChoice(choices, o.current)?.value ?? o.current;
  const out: MenuEntry[] = [];
  for (const e of modelEntries(choices, { current: o.current, governed: o.governed, council: data().council.can(o.sessionId) })) {
    if ('options' in e) {
      out.push({ heading: e.label ?? '' });
      /* S19's two-line rows: the model's mark and name, and what it is on the second line, whole */
      for (const x of e.options) out.push({ label: x.label ?? '', value: x.value, meaning: x.desc ?? '', leadHTML: markHTML(x.value, { size: 16, label: false }), chosen: x.value === now || (now !== SMART_VALUE && modelMark.same(x.value, now)), ...(x.disabled ? { disabled: true } : {}) });
    } else out.push({ label: e.label ?? '', value: e.value, meaning: e.desc ?? '', ...(e.icon ? { icon: e.icon } : {}), ...(e.keys ? { keys: e.keys } : {}), chosen: e.value === SMART_VALUE && now === SMART_VALUE, ...(e.disabled ? { disabled: true } : {}) });
  }
  return [...out, ...effortEntries(), '-', { heading: o.governed ? FOOT_GOVERNED : FOOT_UNGOVERNED }];
}
/** an effort row's value in the "who answers next" menu */
export const EFFORT_VALUE = '__effort:';
/** the effort, under the models (the line's item is "model and effort", S05 B): the engine's levels, the session's own checked. A level
    that cannot be chosen now says why (the capability map) */
function effortEntries(): MenuEntry[] {
  const c = data().sessionControls; if (!c) return [];
  const caps = c.capabilities.get(), levels = caps.launch.efforts;
  if (!levels.length) return [];
  const can = caps.session.changeModel.ok ? caps.session.changeEffort : caps.launch.effort, now = c.launch.get().effort;
  return ['-', { heading: 'Effort' }, ...levels.map((e): MenuEntry => ({ label: e.charAt(0).toUpperCase() + e.slice(1), value: EFFORT_VALUE + e, checked: now === e, role: 'menuitemradio', ...(can.ok ? {} : { disabled: true, desc: can.why }) }))];
}

/** open "who answers next" against `anchor`: the composer's line opens it over the composer, the details pane under its Model row. A pick
    changes who answers the next messages; an effort changes in place (a started session's thread gets its line, S33); a refusal is said */
export function openWhoAnswers(anchor: HTMLElement, o: { sessionId: string; place: 'above' | 'below'; align: 'start' | 'end'; open?: (anchor: HTMLElement, m: Parameters<typeof kit.openMenu>[1]) => HTMLElement | null; council?: () => void; then?: () => void }): void {
  const G = gov(), controls = data().sessionControls;
  (o.open ?? kit.openMenu)(anchor, {
    label: 'Who answers next', variant: 'options', entries: modelMenu({ current: G.model, governed: G.governed, smart: G.smart, sessionId: o.sessionId }), place: o.place, align: o.align, attrs: v7Attrs(),
    onSelect: (v) => {
      if (v.startsWith(EFFORT_VALUE)) { void controls?.setEffort(v.slice(EFFORT_VALUE.length)).then((why) => { if (why) say(why); o.then?.(); }); return; }
      if (v === COUNCIL_VALUE) { o.council?.(); return; }
      setGovernance(v === SMART_VALUE ? { smart: true } : { smart: false, model: v });
      o.then?.();
    }
  });
}
/** the effort alone (the details pane's Effort row, board S40): the engine's levels, the session's own checked */
export function openEffortMenu(anchor: HTMLElement, place: 'above' | 'below' = 'below'): void {
  const controls = data().sessionControls;
  const entries = effortEntries().slice(1);   /* without the rule that parts it from the models */
  if (!controls || !entries.length) return;
  kit.openMenu(anchor, { label: 'Effort', entries, place, align: 'end', attrs: v7Attrs(), onSelect: (v) => { void controls.setEffort(v.slice(EFFORT_VALUE.length)).then((why) => { if (why) say(why); }); } });
}
/** who answers next, as the line and the details pane name it: a council, Smart, or the model's short name */
export function answersNext(sessionId: string): { name: string; model: string | null; icon: string | null } {
  const G = gov(), asking = data().council.armed(sessionId)?.members.length ?? G.council ?? 0;
  if (asking) return { name: 'Council of ' + asking, model: null, icon: 'bots' };
  if (G.smart || !G.model) return { name: G.smart ? 'Smart' : 'Choose a model', model: null, icon: 'spark' };
  return { name: modelMark.short(G.model) || G.model, model: G.model, icon: null };
}

/** the model that will answer `text`: one named in it, else Smart's pick for it, else the chosen one (the reader is of its provider) */
export function answeringFor(text: string, attachments: number): ModelChoice | null {
  const G = gov(), choices = data().details.choices.get();
  const r = routeMentions(text, choices, called);
  if (r.kind === 'one') return r.choice;
  if (G.smart) return smartPreview(choices, { text, attachments })?.choice ?? null;
  return currentChoice(choices, G.model) ?? null;
}
/** the UTF-16 offset of the caret in a composer's text (as `textContent` counts), or its end */
function caretIn(t: HTMLElement): number {
  const sel = getSelection();
  if (!sel || !sel.rangeCount) return (t.textContent ?? '').length;
  const r = sel.getRangeAt(0);
  if (!t.contains(r.endContainer)) return (t.textContent ?? '').length;
  const before = document.createRange(); before.selectNodeContents(t); before.setEnd(r.endContainer, r.endOffset);
  return before.toString().length;
}
/** where an element of a composer's text starts in its `textContent` */
function offsetOf(t: HTMLElement, el: Node): number {
  const before = document.createRange(); before.selectNodeContents(t); before.setEndBefore(el);
  return before.toString().length;
}

export function sessionComposer(slot: HTMLElement, o: SessionComposerOpts): SessionComposer {
  const controls = data().sessionControls;
  /* an input method composes: no read until it is done (feedforward section 4) */
  let composing = false;
  let frame = 0;
  const reader = makeReader({
    read: (req) => data().feedforward.read(req),
    on: () => readsHere('sessions'),
    answering: (t) => { const c = answeringFor(t, present().length); return c ? { provider: c.provider, model: c.model } : null; },
    sessionId: () => o.sessionId() || null,
    governed: () => gov().governed,
    busy: () => composing || !!document.querySelector('.k7-menu[data-floating]'),
    changed: () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; marks(); drawLine(); }); }
  });
  let running = false, hidden = loadLineHidden(), lineSig = '', ph = '';
  const text = (): HTMLElement | null => slot.querySelector<HTMLElement>('.k7-composer__text');
  const root = (): HTMLElement | null => slot.querySelector<HTMLElement>('.k7-composer');
  const value = (): string => text()?.textContent ?? '';
  /* what is attached: each a chip in the text; the send carries those whose chip is still there */
  const attached = new Map<string, Attached>();
  let chipN = 0;
  const present = (): Attached[] => [...(text()?.querySelectorAll<HTMLElement>('[data-att]') ?? [])].map((n) => attached.get(n.dataset['att'] ?? '')).filter((a): a is Attached => !!a);

  /* as the boards write it: S20 while a change waits, S23 after a turn, "Message" otherwise (S33 and the later boards) */
  /* one placeholder for a session's conversation, the same before, during and after a run (QA C1: it switched between "What next?"
     and "Message" while a turn ran); what typing does while a request waits is the line's hint */
  const placeholder = (): string => 'Message';
  const waitHint = (): string => (o.waits() ? 'Your words decline the request' : '');
  /* the session's line, then what its mods say (2b: a mod's status joins the composer's own line, nothing rises) */
  const line = (): LineItem[] => [...lineItems({ text: value(), attachments: present().length, sessionId: o.sessionId(), hidden }), ...(surface.lineItems?.() ?? [])];
  /* a model named in the text ("@sonnet") still routes that message (ADR-0036); "@" itself lists files and bots (QA B4) */
  const choicesNow = () => data().details.choices.get();
  /** to whom the message goes when it names one model: said on the line */
  const routeHint = (t: string): string => { const r = routeMentions(t, choicesNow(), called); return r.kind === 'one' ? 'to ' + mentionName(r.choice, called) + ' only' + (gov().governed ? ', ungoverned' : '') : ''; };
  /** the line's hints: to whom the message goes or what typing does while a request waits; else what the reading will assume; at the
      line's end what the person picked (the row of feedforward section 7.1, as the first-run board draws it) */
  function hints(t: string): { hint: string; hintEnd: string; shows: boolean } {
    const first = routeHint(t) || waitHint(), row = reader.row();
    const assumed = row.assumed.length ? 'Will assume: ' + row.assumed.join(', ') : '';
    return { hint: first || assumed, hintEnd: row.chosen.length ? 'Sent with it: ' + row.chosen.join(', ') : '', shows: !first };
  }
  let hintNow = '', hintEndNow = '';
  function draw(): void {
    const keep = text()?.innerHTML ?? esc(o.draft);
    ph = placeholder(); const h = hints(value() || o.draft); hintNow = h.hint; hintEndNow = h.hintEnd;
    const items = line();
    lineSig = JSON.stringify([items, hintNow, hintEndNow]);
    slot.replaceChildren(kit.composer({ kind: 'session', placeholder: ph, label: 'Message the coding agent', running, line: items, ...(hintNow ? { hint: hintNow } : {}), ...(hintEndNow ? { hintEnd: hintEndNow } : {}), voiceSetup: voiceNeedsSetup(), micOff: micUnavailable(), queueOff: !later('queue') && !o.waits(), stopKeys: 'mod+period', ...(keep ? { textHTML: keep } : {}) }));
    const c = root() as HTMLElement;
    /* "@" files and bots, "/" commands, "$" skills (QA B4); the model that answers is the line's own menu, never "@" */
    wireTriggers(c, { sessionId: () => o.sessionId(), cwd: () => null });
    c.setAttribute('data-hx-composer', '');
    text()?.setAttribute('data-hx-focus', 'composer');
    marks();
  }
  /** the line alone, again (typing changes what Smart would pick and to whom the message goes): the text and its caret are not touched */
  function drawLine(): void {
    const items = line(), h = hints(value()), sig = JSON.stringify([items, h.hint, h.hintEnd]);
    if (sig === lineSig) return;
    lineSig = sig; hintNow = h.hint; hintEndNow = h.hintEnd;
    const fresh = kit.composer({ kind: 'session', line: items, ...(h.hint ? { hint: h.hint } : {}), ...(h.hintEnd ? { hintEnd: h.hintEnd } : {}) }).querySelector('.k7-composer__line');
    const old = slot.querySelector('.k7-composer__line');
    if (fresh && old) old.replaceWith(fresh); else if (fresh) root()?.append(fresh); else old?.remove();
  }
  /* the words the text is read by, each where it stands now (the reader moves them with the text) */
  const marks = (): void => { const t = text(); if (t && !composing) kit.composerMarks(t, () => reader.marks().map((m) => ({ at: m.at, text: m.text, kind: m.kind, chosen: m.chosen }))); };
  /** the text changed: the marks move with it and a read is scheduled */
  const typed = (now = false): void => { const t = text(); reader.input(value(), t ? caretIn(t) : value().length, now); };
  function sync(): void {
    const c = root(); if (!c) { draw(); return; }
    kit.composerRunning(c, running);
    c.toggleAttribute('data-queue-off', !later('queue') && !o.waits());
    const want = placeholder();
    if (want !== ph) { ph = want; const t = text(); t?.setAttribute('data-placeholder', ph); }
    drawLine();
  }

  /** a menu of the composer opens over the whole composer, placed against its box, never over the text (a second line of text would lie
      under a menu placed against a button in the row); the control that opened it is what says it is open */
  function openOver(trigger: HTMLElement, o: Parameters<typeof kit.openMenu>[1]): HTMLElement | null {
    const box = slot.querySelector<HTMLElement>('.k7-composer__box');
    if (!box) return kit.openMenu(trigger, o);
    /* one menu at a time: another of the composer's may be open against the same box (a second opening there would only close it) */
    if (document.querySelector('.k7-menu[data-floating]')) kit.closeMenu();
    const menu = kit.openMenu(box, o);
    const says = trigger.tagName === 'BUTTON';
    /* the layer writes aria-expanded on what the menu is placed against: here that is the box, so it is said on the control instead */
    box.removeAttribute('aria-expanded');
    if (says) trigger.setAttribute('aria-expanded', 'true');
    const host = menu?.parentNode;
    if (menu && host) {
      const gone = new MutationObserver(() => {
        if (menu.isConnected) return;
        gone.disconnect();
        box.removeAttribute('aria-expanded');
        if (says) trigger.setAttribute('aria-expanded', 'false');
        /* the menu gave the focus back to the box, which takes none: it goes to the text */
        requestAnimationFrame(() => { const a = document.activeElement; if (!a || a === document.body || a === box) text()?.focus(); });
      });
      gone.observe(host, { childList: true });
    }
    return menu;
  }

  /* ───────── the line's controls ───────── */
  function toggleGoverned(anchor: HTMLElement): void {
    const G = gov(), f = G.frontier;
    if (!G.governed && f) {
      /* governed mode cannot run (ADR-0037): it says so and offers the way to a model that can */
      const entries = governedUnavailableEntries(f).map((e): MenuEntry => (e === '-' ? '-' : 'title' in e ? { heading: e.title ?? '' } : 'foot' in e ? { heading: e.foot ?? '' } : { label: e.label ?? '', ...(e.value != null ? { value: String(e.value) } : {}), ...(e.icon ? { icon: e.icon } : {}) }));
      openOver(anchor, { label: 'Governed mode is unavailable', entries, place: 'above', align: 'start', attrs: v7Attrs(), onSelect: (v) => { if (v === SETTINGS_VALUE) emit('hx:open-settings', { section: 'models', from: 'composer' }); } });
      return;
    }
    setGovernance({ governed: !G.governed });
    announce(gov().governed ? 'Governed' : 'Ungoverned');
  }
  const lineItem = (id: LineItemId): HTMLElement => slot.querySelector<HTMLElement>('[data-line="' + id + '"]') ?? slot.querySelector<HTMLElement>('.k7-composer__box') ?? slot;
  function openModel(viaKeyboard: boolean, anchor: HTMLElement = lineItem('model')): void {
    openWhoAnswers(anchor, {
      sessionId: o.sessionId(), place: 'above', align: 'start', open: openOver,
      council: () => { requestAnimationFrame(() => { void openCouncilForm(lineItem('model'), o.sessionId(), () => { sync(); }); }); },
      then: () => { sync(); if (viaKeyboard) api.focus(); }
    });
  }
  /** what an item holds when the line has folded it away (a narrow composer, a window under 900 wide: the branch and the context go
      first, S05): the quick menu says it beside the item's name, so nothing is lost with the room. Null for an item that shows */
  function folded(id: LineItemId): string | null {
    const el = slot.querySelector<HTMLElement>('.k7-composer__line > [data-line="' + id + '"][data-fold]');
    if (!el || getComputedStyle(el).display !== 'none') return null;
    return lineItems({ text: value(), attachments: present().length, sessionId: o.sessionId(), hidden: [] }).find((x) => x.attrs?.['data-line'] === id)?.value ?? null;
  }
  /** the quick menu (S05 B): which items show under the composer; a check toggles in place */
  function openQuick(anchor: HTMLElement): void {
    const menu = openOver(anchor, {
      label: 'Quick menu: show under the composer', variant: 'quick', place: 'above', align: 'end', attrs: v7Attrs(),
      entries: [{ heading: 'Quick menu: show under the composer' }, ...LINE_ITEMS.filter((i) => i !== 'careful' || !!controls).map((i) => ({ label: LINE_NAMES[i], value: i, checked: !hidden.includes(i), ...(folded(i) ? { desc: folded(i) as string } : {}) }))]
    });
    menu?.addEventListener('ui:select', (e) => {
      const v = (e as CustomEvent<{ value: string }>).detail.value as LineItemId;
      hidden = hidden.includes(v) ? hidden.filter((x) => x !== v) : [...hidden, v];
      saveLineHidden(hidden);
      drawLine();
    });
  }
  /* a word the text is read by: the reader's question, its options best first (the one in force checked), a typed answer where the
     reader takes one, and the way to leave it as words (feedforward section 9: the same menu as a blank's) */
  function openReading(anchor: HTMLElement): void {
    const t = text(); if (!t || !t.contains(anchor)) return;
    const r = reader.at(offsetOf(t, anchor));
    if (!r) return;
    const typedId = 'ff-typed-' + r.id.replace(/[^\w-]/g, '');
    const foot = r.free ? kit.html.field({ id: typedId, label: 'Something else', value: r.chosen && !r.options.some((x) => x.value === r.value) ? r.value : '', attrs: { 'data-ff-typed': '' } }) : undefined;
    const done = (): void => { marks(); drawLine(); requestAnimationFrame(() => api.focus()); };
    const menu = openOver(anchor, {
      label: r.question || r.reading + ' "' + r.text + '"', place: 'above', align: 'start', attrs: v7Attrs(), ...(foot ? { foot } : {}),
      entries: [{ heading: r.question || r.reading + ' "' + r.text + '"' }, ...r.options.map((x) => ({ label: x.label, value: x.value, desc: x.desc, checked: x.value === r.value, role: 'menuitemradio' })), '-', { label: 'Leave it as words', value: '__drop', icon: 'close' }, { heading: 'Dashed is my guess, solid your choice' }],
      onSelect: (v) => {
        if (v === '__drop') { reader.drop(r.id); announce('Dropped ' + r.text); } else reader.choose(r.id, v);
        done();
      }
    });
    /* the typed answer: Enter in the field takes it as the reading */
    menu?.querySelector<HTMLInputElement>('[data-ff-typed]')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const v = (e.target as HTMLInputElement).value.trim();
      e.preventDefault(); e.stopPropagation();
      if (v) reader.choose(r.id, v, true);
      kit.closeMenu(); done();
    });
  }

  /* ───────── "+": attach, mention a file, a command, the quick menu ───────── */
  function addAttached(list: readonly Attached[]): void {
    const t = text(); if (!t) return;
    t.focus();
    for (const a of list) {
      if (present().some((x) => (a.path ? x.path === a.path : x.name === a.name))) continue;
      const id = 'a' + (++chipN);
      attached.set(id, a);
      /* a chip in the text (owner, 25 November): its name shows; the file rides with the message, so the chip adds no words */
      kit.composerInsertChip(t, kit.html.inlineChip({ kind: 'reference', text: a.name, words: '', attrs: { 'data-att': id, 'data-tip': a.path ?? a.name, 'data-att-kind': a.kind } }));
    }
    drawLine();
  }
  function pick(kind: 'file' | 'folder'): void {
    data().files.pick(kind).then(addAttached).catch((e: unknown) => { say(e instanceof Error ? e.message : 'Attaching did not work'); }).finally(() => { api.focus(); });
  }
  const insert = (s: string): void => { const t = text(); if (!t) return; t.focus(); kit.composerInsert(t, (value() && !/\s$/.test(value()) ? ' ' : '') + s); };
  /** mention a file: the gateway completes the word; a folder opens, a file is written as its reference */
  function openMention(word: string): void {
    void data().files.complete(word, o.sessionId()).then((r) => {
      const anchor = slot.querySelector<HTMLElement>('[data-plus]') ?? slot;
      const entries: MenuEntry[] = r.items.length
        ? [{ heading: 'Mention a file' }, ...r.items.map((i) => ({ label: i.display, value: i.text, ...(i.meta ? { desc: i.meta } : {}), icon: /[:/]$/.test(i.text) ? 'folder' : 'file' }))]
        : [{ heading: 'Mention a file' }, { heading: r.unavailable ?? 'No files match.' }];
      openOver(anchor, { label: 'Mention a file', entries, place: 'above', align: 'start', attrs: v7Attrs(), onSelect: (v) => { if (/\/$/.test(v)) requestAnimationFrame(() => { openMention(v); }); else insert(v + ' '); } });
    });
  }
  function openAdd(anchor: HTMLElement): void {
    openOver(anchor, {
      label: 'Add', place: 'above', align: 'start', attrs: v7Attrs(),
      entries: [
        { label: 'Attach a file', value: 'file', icon: 'file' }, { label: 'Add a folder to context', value: 'folder', icon: 'folder' },
        ...(data().info.live ? [{ label: 'Mention a file', value: '@file:', icon: 'at' }] : []), { label: 'Commands', value: '/', icon: 'slash' },
        '-', { label: 'Show under the composer', value: 'quick', icon: 'sliders' }
      ],
      onSelect: (v) => {
        requestAnimationFrame(() => {
          if (v === 'file' || v === 'folder') pick(v);
          else if (v === '@file:') openMention(v);
          else if (v === 'quick') openQuick(anchor);
          else insert(v);
        });
      }
    });
  }

  /* ───────── events: the slot's, so they hold across a redraw ───────── */
  slot.addEventListener('ui:add', (e) => { e.preventDefault(); openAdd(slot.querySelector<HTMLElement>('[data-plus]') ?? slot); });
  slot.addEventListener('ui:send', (e) => {
    const t = (e as CustomEvent<{ text: string }>).detail.text;
    /* what travels (section 7.1): everything the row shows, or only the person's picks; the row shows nothing when a hint took its place */
    const travels = loadFeedforward().travels === 'picked' || !hints(t).shows ? 'picked' : 'row';
    const feedforward = reader.commit(travels), attachments = present();
    const assume = [...(feedforward?.readings ?? []).map((x) => '>' + x.label), costAssume(gov())];
    reader.forget(); attached.clear();
    o.send(t, { assume, attachments, ...(feedforward ? { feedforward } : {}) });
    requestAnimationFrame(sync);
  });
  slot.addEventListener('ui:steer', (e) => { e.preventDefault(); const c = root(); if (c) (c.querySelector('[data-send]') as HTMLElement | null)?.click(); });   /* ctrl Enter sends as Enter does until the keys get their own pass (owner, 25 November) */
  slot.addEventListener('ui:refused', () => { say('The agent is still working.'); });
  slot.addEventListener('ui:stop', () => { o.stop(); });
  voiceTool(slot, () => null);   /* the voice circle: it talks once a voice model is set up, and says what it needs until then */
  micTool(slot);                 /* a build with no dictation says so at the mic */
  slot.addEventListener('ui:mark', (e) => { openReading((e as CustomEvent<{ text: string; kind: string; el: HTMLElement }>).detail.el); });
  let stopHearing: (() => void) | null = null;
  slot.addEventListener('ui:dictate', (e) => {
    stopHearing?.(); stopHearing = null;
    if ((e as CustomEvent<{ on: boolean }>).detail.on) stopHearing = dictate(slot, null);   /* the words arrive in the text where the caret stands (the kit's Composer) */
  });
  slot.addEventListener('input', () => { typed(); marks(); drawLine(); });
  slot.addEventListener('compositionstart', () => { composing = true; });
  slot.addEventListener('compositionend', () => { composing = false; typed(); });
  slot.addEventListener('click', (e) => {
    const t = e.target as Element;
    const item = t.closest<HTMLElement>('[data-line]');
    if (item?.dataset['line'] === 'careful') { if (controls) openCarefulFor(item, 'above'); return; }
    if (item?.dataset['line'] === 'model') { openModel(false, item); return; }
    /* a press on the line itself (not on one of its controls) opens the quick menu (S05 B) */
    const l = t.closest<HTMLElement>('.k7-composer__line');
    if (l && !t.closest('button')) openQuick(lineItem('model'));
  });
  /* KEYMAP section 7: alt+G (how careful, or governed where there is no scale), alt+S (Smart), alt+M (who answers next), alt+C (a
     council), alt+A (attach); alt+V (talk) and Esc while dictating are the kit Composer's own; ArrowUp in an empty composer brings your
     last message back */
  slot.addEventListener('keydown', (e) => {
    if (!(e.target as Element).closest('.k7-composer__text')) return;
    if (e.key === 'ArrowUp' && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && !value().trim()) { const last = o.lastMessage(); if (last) { e.preventDefault(); api.setValue(last); } return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code === 'KeyG') { e.preventDefault(); const item = lineItem('careful'); if (controls) openCarefulFor(item, 'above'); else toggleGoverned(item); }
    else if (e.code === 'KeyS') { e.preventDefault(); setGovernance({ smart: !gov().smart }); }
    else if (e.code === 'KeyC') { e.preventDefault(); requestAnimationFrame(() => { void openCouncilForm(lineItem('model'), o.sessionId(), () => { sync(); }); }); }
    else if (e.code === 'KeyM') { e.preventDefault(); requestAnimationFrame(() => openModel(true)); }
    else if (e.code === 'KeyA') { e.preventDefault(); openAdd(slot.querySelector<HTMLElement>('[data-plus]') ?? slot); }
  });
  /* files dropped on the composer or pasted into it: each a chip, as "+" attaches one (the desktop app's host reports its drags with
     the files' paths; the page's own drop and paste know names only) */
  composerFiles(slot, addAttached);
  const d = data().details;
  d.governance.subscribe(sync); d.choices.subscribe(sync); d.context.subscribe(sync); d.environment.subscribe(sync);
  data().council.subscribe(sync);
  controls?.launch.subscribe(sync); controls?.capabilities.subscribe(sync);

  /* Settings › General › Under the composer turns the same items on and off: the line follows */
  const offLine = on('hx:session-line', () => { if (!slot.isConnected) { offLine(); return; } hidden = loadLineHidden(); drawLine(); });
  const api: SessionComposer = {
    el: slot,
    get input() { return text(); },
    get value() { return value(); },
    setValue(t) { const n = text(); if (!n) return; n.focus(); kit.composerSet(n, t); },
    focus() { text()?.focus(); },
    setRunning(on) { running = on; sync(); },
    redrawLine() { drawLine(); },
    swap(html) {
      const n = text(); if (!n) return '';
      const was = (n.textContent ?? '').trim() || n.querySelector('[data-att]') ? n.innerHTML : '';
      /* another draft: the readings of this one are forgotten, and the one put back is read without waiting */
      reader.forget();
      n.innerHTML = html;
      n.dispatchEvent(new Event('input', { bubbles: true }));
      typed(true);
      return was;
    },
    sync
  };
  draw();
  if (o.draft) typed(true);
  return api;
}
export { bestMention };
