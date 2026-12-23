/* Composer: its behaviour, moved as it was from wire.ts; wire.ts wires it on every Composer once (docs/kit/RULES.md). State lives in ARIA and data attributes. */
import { icon } from '../../icons';
import { emit } from '../events';
import { VOICE_SETUP } from './composer';
import { composerForget, composerRemember, wireComposerEditing } from './editing';

/** Composer (12.2). Enter sends (queues while it runs, S06 B), ctrl Enter steers, Shift Enter is a new line; the end button is voice
    with no text, send with text, stop while it runs. It fires, each cancelable where an action follows:
      ui:send {text, queue}   ui:steer {text}   ui:stop   ui:voice {setup} (the circle pressed with no text; `setup`: no voice model yet)
      ui:add                  "+" was pressed (the app picks what to add; `composerInsert` puts it in the text)
      ui:dictate {on, mode}   the mic was switched on or off (aria-pressed says which): `toggle` by a press or alt+V, `hold` while held
      ui:dictate-unavailable  the mic was pressed, held or keyed in a build with no dictation (`data-mic-off`): nothing started
      ui:files {files, via}   files were dropped on it or pasted into it (editing.ts)
      ui:refused              Enter while a turn runs where nothing queues (`data-queue-off`): the text stays
    The voice circle is never hidden (owner, 26 November): `data-voice-setup` (ComposerOpts.voiceSetup) says no voice model is set up
    yet, in the circle's name and tip, and ui:voice fires all the same (the app then says what voice needs). `data-queue-off`: nothing
    queues here, so there is no send while a turn runs (a control shows only once its feature exists).
    Stop is a button of its own at the start of the right cluster, there only while `data-running` is set (owner, 25 November: the
    primary circle never turns into Stop) */
export function wireComposer(c: HTMLElement): void {
  const t = c.querySelector<HTMLElement>('.k7-composer__text'), b = c.querySelector<HTMLButtonElement>('[data-send]');
  if (!t || !b) return;
  const setUp = (): boolean => c.hasAttribute('data-voice-setup'), noQueue = (): boolean => c.hasAttribute('data-queue-off');
  const sync = (): void => {
    const typed = (t.textContent ?? '').trim().length > 0, running = c.hasAttribute('data-running');
    c.toggleAttribute('data-typed', typed);
    const [glyphName, label] = typed ? ['arrowup', running ? 'Queue' : 'Send'] : ['waveform', setUp() ? VOICE_SETUP : 'Talk'];
    if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.setAttribute('data-tip', label); b.innerHTML = icon(glyphName, { size: 'm', class: 'k7-ic' }); }
    /* pressed with no voice model, the circle opens what says so (a dialog of one action) */
    if (!typed && setUp()) b.setAttribute('aria-haspopup', 'dialog'); else b.removeAttribute('aria-haspopup');
    /* the voice circle always shows; there is no send while a turn runs where nothing queues (a control shows only once its feature exists) */
    b.hidden = typed && running && noQueue();
  };
  const send = (steer: boolean): void => {
    const text = (t.textContent ?? '').trim();
    if (!text) return;
    if (c.hasAttribute('data-running') && noQueue()) { emit(c, 'ui:refused', {}); return; }
    if (emit(c, steer ? 'ui:steer' : 'ui:send', { text, queue: c.hasAttribute('data-running') && !steer }, true)) { t.textContent = ''; composerForget(t); sync(); }
  };
  const tidy = (): void => { if (!t.textContent && t.childElementCount === 1 && t.firstElementChild?.nodeName === 'BR') t.replaceChildren(); };
  t.addEventListener('input', (e) => { if (!(e as InputEvent).isComposing) tidy(); sync(); });
  t.addEventListener('compositionend', tidy);
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.defaultPrevented) return;
    if (c.hasAttribute('data-listening')) return;   /* listening: Enter keeps the dictated words and sends nothing (editing.ts) */
    e.preventDefault();
    send(e.ctrlKey || e.metaKey);
  });
  b.addEventListener('click', () => {
    if ((t.textContent ?? '').trim()) { send(false); return; }
    emit(c, 'ui:voice', { setup: setUp() });
  });
  /* Stop is its own button, there while a turn runs (`data-running`, which the app sets and clears in place: composerRunning) */
  c.querySelector('[data-stop]')?.addEventListener('click', () => { if (c.hasAttribute('data-running')) emit(c, 'ui:stop', {}); });
  new MutationObserver(sync).observe(c, { attributes: true, attributeFilter: ['data-running', 'data-queue-off', 'data-voice-setup'] });
  c.querySelector('[data-plus]')?.addEventListener('click', () => { emit(c, 'ui:add', {}); });
  /* a word the text is read by (composerMarks): pressing it, or alt ArrowDown with the caret in it, asks what it is read as */
  const markAt = (n: Node | null): HTMLElement | null => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>(FF) ?? null;
  const ask = (el: HTMLElement): void => { emit(c, 'ui:mark', { text: el.textContent ?? '', kind: el.getAttribute('data-ff') ?? '', el }); };
  t.addEventListener('click', (e) => { const m = markAt(e.target as Node); if (m) ask(m); });
  t.addEventListener('keydown', (e) => { if (e.key !== 'ArrowDown' || !e.altKey) return; const m = markAt(getSelection()?.anchorNode ?? null) ?? markAt(e.target as Node); if (m) { e.preventDefault(); ask(m); } });
  /* a mark focused in a text that cannot be edited (readOnly): Enter or Space asks, as a button does */
  t.addEventListener('keydown', (e) => { const m = (e.key === 'Enter' || e.key === ' ') && c.hasAttribute('data-read-only') ? markAt(e.target as Node) : null; if (m) { e.preventDefault(); e.stopImmediatePropagation(); ask(m); } }, true);
  /* its own undo, a chip as one unit, paste, files dropped and pasted, the mic (a press, alt+V, or held): editing.ts */
  wireComposerEditing(c);
  sync();
}
/** say that the composer's turn runs, or no longer does, in place (no redraw): Stop shows or goes, the send's name follows */
export function composerRunning(c: HTMLElement, on: boolean): void {
  const root = c.matches('.k7-composer') ? c : c.querySelector<HTMLElement>('.k7-composer');
  if (root && root.hasAttribute('data-running') !== on) root.toggleAttribute('data-running', on);
}
/** put `text` into a composer at the caret (at the end when the caret is elsewhere), as if typed: the composer's own input handling follows */
export function composerInsert(c: HTMLElement, text: string): void {
  const t = c.matches('.k7-composer__text') ? c : c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  const r = sel && sel.rangeCount && t.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
  composerRemember(t, 'edit');
  if (r) { r.deleteContents(); r.insertNode(document.createTextNode(text)); r.collapse(false); } else t.append(text);
  t.dispatchEvent(new Event('input', { bubbles: true }));
}
/** a chip set into a composer's text at the caret (a file added with "+": the kit's InlineChip with `words`), then a space: one unit
    for the caret and Backspace, its words what is sent. `html` is trusted kit markup */
export function composerInsertChip(c: HTMLElement, html: string): void {
  const t = c.matches('.k7-composer__text') ? c : c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  const r = sel && sel.rangeCount && t.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
  const mark = document.createElement('span'), space = document.createTextNode(' ');
  composerRemember(t, 'edit');
  if (r) { r.deleteContents(); r.insertNode(space); r.insertNode(mark); } else t.append(mark, space);
  /* written into the page as markup, in place: an orb made in a template and moved in is not painted by its worker */
  mark.insertAdjacentHTML('beforebegin', html); mark.remove();
  const after = document.createRange(); after.setStart(space, 1); after.collapse(true);
  sel?.removeAllRanges(); sel?.addRange(after);
  t.dispatchEvent(new Event('input', { bubbles: true }));
}
/** a mention in a composer's text, to draw as its chip: where it starts in the text, its exact words, and the chip (kit markup with `words`) */
export interface ComposerChip { at: number; text: string; html: string }
/** Draw the finished mentions of a composer's text as chips, in place. Each run of typed text is read by `find`; a mention the caret
    is still inside, or right after, stays words (it is being typed) and becomes its chip once something follows it. A chip is one
    unit (not editable inside): the caret steps over it and one Backspace takes it out; its own text is the words typed, so what the
    composer sends is the same text, byte for byte. Nothing is drawn while an input method composes. */
export function composerChips(t: HTMLElement, find: (text: string) => readonly ComposerChip[]): void {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  for (const n of [...t.childNodes]) {
    if (n.nodeType !== 3) continue;
    const text = n.textContent ?? '';
    if (!text.trim()) continue;
    const caret = sel && sel.rangeCount && sel.isCollapsed && sel.anchorNode === n ? sel.anchorOffset : -1;
    const marks = [...find(text)].sort((x, y) => x.at - y.at).filter((m) => m.text && text.startsWith(m.text, m.at) && !(caret > m.at && caret <= m.at + m.text.length));
    if (!marks.length) continue;
    const parts: Node[] = [], slots: Array<{ el: HTMLElement; html: string }> = [];
    let i = 0, caretNode: Text | null = null, caretOff = 0;
    const words = (from: number, to: number): void => {
      if (to <= from && !(caret === from && !caretNode)) return;
      const tn = document.createTextNode(text.slice(from, to)); parts.push(tn);
      if (caret >= from && caret <= to && !caretNode) { caretNode = tn; caretOff = caret - from; }
    };
    for (const m of marks) {
      if (m.at < i) continue;
      words(i, m.at);
      const slot = document.createElement('span'); parts.push(slot); slots.push({ el: slot, html: m.html });
      i = m.at + m.text.length;
    }
    words(i, text.length);
    (n as ChildNode).replaceWith(...parts);
    for (const x of slots) { x.el.insertAdjacentHTML('beforebegin', x.html); x.el.remove(); }
    if (caret >= 0 && caretNode && sel) { const r = document.createRange(); r.setStart(caretNode, caretOff); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
  }
}
/** a word of a composer's text that the app reads as something (feedforward, 17; board S20): where it starts in the text, its exact
    words, what it is read as (`kind`, the app's), and whether that reading is the person's choice (solid) or still a guess (dashed) */
export interface ComposerMark { at: number; text: string; kind?: string; chosen?: boolean }
const FF = '.k7-mark[data-ff]';
/** how far into `t`'s text the caret is (its chips counted by their words), or -1 when the caret is elsewhere */
function caretAt(t: HTMLElement): number {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !sel.anchorNode || !t.contains(sel.anchorNode)) return -1;
  const r = document.createRange(); r.selectNodeContents(t); r.setEnd(sel.anchorNode, sel.anchorOffset);
  return r.toString().length;
}
/** the text nodes of `t` a person can type in (a chip's own words are one unit), each with where it starts */
function typedRuns(t: HTMLElement): Array<{ node: Text; from: number }> {
  const out: Array<{ node: Text; from: number }> = [];
  let at = 0;
  const walk = (n: Node): void => {
    if (n.nodeType === 3) { out.push({ node: n as Text, from: at }); at += (n.textContent ?? '').length; return; }
    if (n instanceof HTMLElement && n.getAttribute('contenteditable') === 'false') { at += (n.textContent ?? '').length; return; }
    n.childNodes.forEach(walk);
  };
  t.childNodes.forEach(walk);
  return out;
}
/** Draw the words a composer's text is read by as the kit's Marks, in place (board S20: "auto margins", "page"): dashed under a guess,
    solid once the person chose. A mark stays text: it is typed through and deleted as words are. The text is only drawn again when the
    marks changed (so typing elsewhere moves nothing), never while an input method composes; the caret keeps its place. A press on a
    mark, or alt ArrowDown with the caret in it, fires `ui:mark` {text, kind, el} on the composer (wireComposer). */
export function composerMarks(c: HTMLElement, find: (text: string) => readonly ComposerMark[]): void {
  const t = c.matches('.k7-composer__text') ? c : c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  const text = t.textContent ?? '';
  const want = [...find(text)].filter((m) => m.text && text.startsWith(m.text, m.at)).sort((x, y) => x.at - y.at);
  const have = [...t.querySelectorAll<HTMLElement>(FF)];
  if (!want.length && !have.length) return;
  /* the marks already drawn, by where they are now: the same ones are kept as they are (only what they are read as is said again) */
  const runs = typedRuns(t);
  const placeOf = (el: HTMLElement): number => runs.find((r) => el.contains(r.node))?.from ?? -1;
  if (have.length === want.length && have.every((el, i) => { const w = want[i] as ComposerMark; return placeOf(el) === w.at && el.textContent === w.text && el.childNodes.length === 1; })) {
    have.forEach((el, i) => { const w = want[i] as ComposerMark; el.setAttribute('data-mark', w.chosen ? 'chosen' : 'shown'); if (w.kind) el.setAttribute('data-ff', w.kind); });
    return;
  }
  /* the caret is put back only while the text has the focus: a selection set in an editable text takes the focus there (Esc left) */
  const caret = t.contains(document.activeElement) ? caretAt(t) : -1;
  /* a mark the text did not have draws in (the Mark's entrance); one that only moved with the text, or was drawn again, does not */
  const had = new Set(have.map((el) => el.textContent ?? ''));
  for (const el of have) el.replaceWith(...el.childNodes);
  t.normalize();
  for (const w of [...want].reverse()) {
    const run = typedRuns(t).find((r) => w.at >= r.from && w.at + w.text.length <= r.from + (r.node.textContent ?? '').length);
    if (!run) continue;   /* a reading that crosses a chip is not drawn */
    const r = document.createRange(); r.setStart(run.node, w.at - run.from); r.setEnd(run.node, w.at - run.from + w.text.length);
    const span = document.createElement('span');
    span.className = 'k7-mark'; span.setAttribute('data-kit', 'Mark'); span.setAttribute('data-mark-kind', 'feedforward'); span.setAttribute('data-mark', w.chosen ? 'chosen' : 'shown'); span.setAttribute('data-ff', w.kind ?? '');
    if (!had.has(w.text)) { span.setAttribute('data-mark-new', ''); span.addEventListener('animationend', () => { span.removeAttribute('data-mark-new'); }, { once: true }); }
    span.setAttribute('role', 'button'); span.setAttribute('aria-haspopup', 'menu');   /* it opens its readings (the Mark's own markup); its menu's state is said on it */
    if (t.getAttribute('contenteditable') === 'false') span.tabIndex = 0;   /* read only: each mark a stop of its own */
    r.surroundContents(span);
  }
  if (caret < 0) return;
  const sel = getSelection(), after = typedRuns(t);
  const hit = after.find((r) => caret >= r.from && caret <= r.from + (r.node.textContent ?? '').length) ?? after[after.length - 1];
  if (!sel || !hit) return;
  const back = document.createRange(); back.setStart(hit.node, Math.max(0, Math.min((hit.node.textContent ?? '').length, caret - hit.from))); back.collapse(true);
  sel.removeAllRanges(); sel.addRange(back);
}
/** who or what an "@" can name in a composer */
export interface KitMentions {
  /** the menu's name ("Members", "Bots": its heading) and the line at its foot */ label: string; foot?: () => string;
  /** what can be named now: `value` is written after the "@", `label` and `desc` are shown, `leadHTML` leads the row (an orb, a mark) */
  entries(): readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[];
  /** the mentions a text holds, each drawn in the composer as the chip a sent message shows (composerChips); none: a mention stays words */
  chips?(text: string): readonly ComposerChip[];
  /** the character that opens the list: "@" (the default), "/" for commands (board S31), "$" for skills (board S32) */
  trigger?: string;
  /** what the list holds for what is typed after the trigger, when the source is asked each time (a gateway's completions); the rows
      come back filtered. Without it `entries` is read and filtered here */
  query?(typed: string): Promise<readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[]>;
  /** what a chosen row writes in place of the trigger and what was typed (a skill's "/name "); "<trigger><value> " without it */
  write?(value: string): string;
  /** the line the list says when nothing matches (a source that cannot answer says why); none: the list closes */
  none?: () => string;
}
/** "@" in a composer (owner, 25 November: as the composer's lists of boards S31 and S32): typing "@" and a few letters opens the kit's
    Menu over the composer, under its heading, with what matches; choosing a row writes "@value " in place of what was typed, and a
    finished mention is drawn as its chip (`src.chips`); Escape, or a space, closes it. One open menu at a time (the kit's layer) */
export function composerMentions(c: HTMLElement, src: KitMentions, open: (anchor: HTMLElement, o: { label: string; entries: readonly unknown[]; onSelect(v: string): void }) => HTMLElement | null, close: () => void): void {
  const t = c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  let shown = false, menu: HTMLElement | null = null;   /* the list now open: a list just replaced is still leaving the page, and is never the one chosen from */
  const trigger = src.trigger ?? '@';
  /* the trigger at the text's start or after a space, and what follows it (a path's slashes and a file reference's colon too) */
  const pattern = new RegExp('(^|\\s)' + trigger.replace(/[$^\\/.*+?()[\]{}|]/g, '\\$&') + '([\\w.:/-]*)$');
  let asked = 0;
  const typing = (): { query: string; node: Text; from: number; to: number } | null => {
    const sel = getSelection();
    const n = sel && sel.rangeCount && sel.isCollapsed ? sel.anchorNode : null;
    if (!n || n.nodeType !== 3 || !t.contains(n)) return null;
    const before = (n.textContent ?? '').slice(0, sel?.anchorOffset ?? 0);
    const m = pattern.exec(before);
    return m ? { query: (m[2] ?? '').toLowerCase(), node: n as Text, from: before.length - (m[2] ?? '').length - 1, to: before.length } : null;
  };
  const hide = (): void => { if (shown) { shown = false; close(); } };
  const chips = (): void => { if (src.chips) composerChips(t, src.chips); };
  t.addEventListener('compositionend', chips);
  t.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) chips();
    const q = typing();
    if (!q) { hide(); return; }
    if (src.query) {
      /* a source asked each time: the answer is drawn when it comes, if the same word is still being typed */
      const n = ++asked;
      void src.query(q.query).then((rows) => { if (n === asked && typing()?.query === q.query) show(q, rows); }, () => { if (n === asked) hide(); });
      return;
    }
    show(q, src.entries().filter((e) => e.value.toLowerCase().startsWith(q.query) || e.label.toLowerCase().startsWith(q.query)));
  });
  const show = (q: NonNullable<ReturnType<typeof typing>>, rows: readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[]): void => {
    const none = !rows.length ? src.none?.() : undefined;
    if (!rows.length && !none) { hide(); return; }
    const foot = src.foot?.();
    if (shown) { shown = false; close(); }   /* the list is drawn again for what is typed now (the layer would take a second opening on one anchor for a toggle) */
    menu = open(c.querySelector<HTMLElement>('.k7-composer__box') ?? c, {
      label: src.label,
      entries: [{ heading: src.label }, ...rows.map((e) => ({ label: e.label, value: e.value, ...(e.desc ? { desc: e.desc } : {}), ...(e.leadHTML ? { leadHTML: e.leadHTML } : e.icon ? { icon: e.icon } : {}) })), ...(none ? [{ heading: none }] : []), ...(foot ? ['-', { heading: foot }] : [])],
      onSelect: (v) => {
        shown = false;
        const now = typing() ?? q;
        const text = now.node.textContent ?? '';
        composerRemember(t, 'edit');   /* a pick is one step for the undo */
        const put = src.write ? src.write(v) : trigger + v + ' ';
        now.node.textContent = text.slice(0, now.from) + put + text.slice(now.to);
        const r = document.createRange(); r.setStart(now.node, now.from + put.length); r.collapse(true);
        const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(r);
        t.focus();
        t.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    shown = !!menu;
    t.focus();   /* typing goes on in the text: the menu is chosen from with the pointer, or with the arrows once it has focus (ArrowDown) */
  };
  t.addEventListener('keydown', (e) => {
    if (!shown) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.key === 'ArrowDown') { const first = menu?.querySelector<HTMLElement>('[data-kit~="MenuRow"]'); if (first) { e.preventDefault(); first.focus(); } }
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { const first = menu?.querySelector<HTMLElement>('[data-kit~="MenuRow"]'); if (first) { e.preventDefault(); e.stopPropagation(); first.click(); } }   /* Enter or Tab takes what the letters name */
  }, true);
  /* the list goes when the focus leaves both the text and the list (opening it passes the focus through it for a moment) */
  t.addEventListener('blur', () => { setTimeout(() => { const a = document.activeElement; if (a !== t && !a?.closest('.k7-menu[data-floating]')) hide(); }, 0); });
}
