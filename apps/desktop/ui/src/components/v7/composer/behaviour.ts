import { icon } from '../../icons';
import { emit } from '../events';
import { VOICE_SETUP } from './composer';
import { caretTo } from './caret';
import { composerForget, composerRemember, wireComposerEditing } from './editing';

export function wireComposer(c: HTMLElement): void {
  const t = c.querySelector<HTMLElement>('.k7-composer__text'), b = c.querySelector<HTMLButtonElement>('[data-send]');
  if (!t || !b) return;
  const setUp = (): boolean => c.hasAttribute('data-voice-setup'), noQueue = (): boolean => c.hasAttribute('data-queue-off');
  const sync = (): void => {
    const typed = (t.textContent ?? '').trim().length > 0, running = c.hasAttribute('data-running');
    c.toggleAttribute('data-typed', typed);
    const [glyphName, label] = typed ? ['arrowup', running ? 'Queue' : 'Send'] : ['waveform', setUp() ? VOICE_SETUP : 'Talk'];
    if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.setAttribute('data-tip', label); b.innerHTML = icon(glyphName, { size: 'm', class: 'k7-ic' }); }
    if (!typed && setUp()) b.setAttribute('aria-haspopup', 'dialog'); else b.removeAttribute('aria-haspopup');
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
    if (c.hasAttribute('data-listening')) return;
    e.preventDefault();
    send(e.ctrlKey || e.metaKey);
  });
  b.addEventListener('click', () => {
    if ((t.textContent ?? '').trim()) { send(false); return; }
    emit(c, 'ui:voice', { setup: setUp() });
  });
  c.querySelector('[data-stop]')?.addEventListener('click', () => { if (c.hasAttribute('data-running')) emit(c, 'ui:stop', {}); });
  new MutationObserver(sync).observe(c, { attributes: true, attributeFilter: ['data-running', 'data-queue-off', 'data-voice-setup'] });
  c.querySelector('[data-plus]')?.addEventListener('click', () => { emit(c, 'ui:add', {}); });
  const markAt = (n: Node | null): HTMLElement | null => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>(FF) ?? null;
  const ask = (el: HTMLElement): void => { emit(c, 'ui:mark', { text: el.textContent ?? '', kind: el.getAttribute('data-ff') ?? '', el }); };
  t.addEventListener('click', (e) => { const m = markAt(e.target as Node); if (m) ask(m); });
  t.addEventListener('keydown', (e) => { if (e.key !== 'ArrowDown' || !e.altKey) return; const m = markAt(getSelection()?.anchorNode ?? null) ?? markAt(e.target as Node); if (m) { e.preventDefault(); ask(m); } });
  t.addEventListener('keydown', (e) => { const m = (e.key === 'Enter' || e.key === ' ') && c.hasAttribute('data-read-only') ? markAt(e.target as Node) : null; if (m) { e.preventDefault(); e.stopImmediatePropagation(); ask(m); } }, true);
  wireComposerEditing(c);
  sync();
}
export function composerRunning(c: HTMLElement, on: boolean): void {
  const root = c.matches('.k7-composer') ? c : c.querySelector<HTMLElement>('.k7-composer');
  if (root && root.hasAttribute('data-running') !== on) root.toggleAttribute('data-running', on);
}
export function composerInsertChip(c: HTMLElement, html: string): void {
  const t = c.matches('.k7-composer__text') ? c : c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  const r = sel && sel.rangeCount && t.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
  const mark = document.createElement('span'), space = document.createTextNode(' ');
  composerRemember(t, 'edit');
  if (r) { r.deleteContents(); r.insertNode(space); r.insertNode(mark); } else t.append(mark, space);
  const before = document.createRange(); before.selectNodeContents(t); before.setEndBefore(mark);
  if (/\S$/.test(before.toString())) mark.before(' ');
  mark.insertAdjacentHTML('beforebegin', html); mark.remove();
  const after = document.createRange(); after.setStart(space, 1); after.collapse(true);
  sel?.removeAllRanges(); sel?.addRange(after);
  t.dispatchEvent(new Event('input', { bubbles: true }));
}
export interface ComposerChip { at: number; text: string; html: string }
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
export interface ComposerMark { at: number; text: string; kind?: string; chosen?: boolean }
const FF = '.k7-mark[data-ff]';
function caretAt(t: HTMLElement): number {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !sel.anchorNode || !t.contains(sel.anchorNode)) return -1;
  const r = document.createRange(); r.selectNodeContents(t); r.setEnd(sel.anchorNode, sel.anchorOffset);
  return r.toString().length;
}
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
export function composerMarks(c: HTMLElement, find: (text: string) => readonly ComposerMark[]): void {
  const t = c.matches('.k7-composer__text') ? c : c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  const text = t.textContent ?? '';
  const want = [...find(text)].filter((m) => m.text && text.startsWith(m.text, m.at)).sort((x, y) => x.at - y.at);
  const have = [...t.querySelectorAll<HTMLElement>(FF)];
  if (!want.length && !have.length) return;
  const runs = typedRuns(t);
  const placeOf = (el: HTMLElement): number => runs.find((r) => el.contains(r.node))?.from ?? -1;
  if (have.length === want.length && have.every((el, i) => { const w = want[i] as ComposerMark; return placeOf(el) === w.at && el.textContent === w.text && el.childNodes.length === 1; })) {
    have.forEach((el, i) => { const w = want[i] as ComposerMark; el.setAttribute('data-mark', w.chosen ? 'chosen' : 'shown'); if (w.kind) el.setAttribute('data-ff', w.kind); });
    return;
  }
  const caret = t.contains(document.activeElement) ? caretAt(t) : -1;
  const had = new Set(have.map((el) => el.textContent ?? ''));
  for (const el of have) el.replaceWith(...el.childNodes);
  t.normalize();
  for (const w of [...want].reverse()) {
    const run = typedRuns(t).find((r) => w.at >= r.from && w.at + w.text.length <= r.from + (r.node.textContent ?? '').length);
    if (!run) continue;
    const r = document.createRange(); r.setStart(run.node, w.at - run.from); r.setEnd(run.node, w.at - run.from + w.text.length);
    const span = document.createElement('span');
    span.className = 'k7-mark'; span.setAttribute('data-kit', 'Mark'); span.setAttribute('data-mark-kind', 'feedforward'); span.setAttribute('data-mark', w.chosen ? 'chosen' : 'shown'); span.setAttribute('data-ff', w.kind ?? '');
    if (!had.has(w.text)) { span.setAttribute('data-mark-new', ''); span.addEventListener('animationend', () => { span.removeAttribute('data-mark-new'); }, { once: true }); }
    span.setAttribute('role', 'button'); span.setAttribute('aria-haspopup', 'menu');
    if (t.getAttribute('contenteditable') === 'false') span.tabIndex = 0;
    r.surroundContents(span);
  }
  if (caret < 0) return;
  const sel = getSelection(), after = typedRuns(t);
  const hit = after.find((r) => caret >= r.from && caret <= r.from + (r.node.textContent ?? '').length) ?? after[after.length - 1];
  if (!sel || !hit) return;
  const back = document.createRange(); back.setStart(hit.node, Math.max(0, Math.min((hit.node.textContent ?? '').length, caret - hit.from))); back.collapse(true);
  sel.removeAllRanges(); sel.addRange(back);
}
export interface KitMentions {
  label: string; foot?: () => string;
  entries(): readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[];
  chips?(text: string): readonly ComposerChip[];
  trigger?: string;
  query?(typed: string): Promise<readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[]>;
  write?(value: string): string;
  none?: () => string;
}
export function composerMentions(c: HTMLElement, src: KitMentions, open: (anchor: HTMLElement, o: { label: string; entries: readonly unknown[]; onSelect(v: string): void; onClose(): void }) => HTMLElement | null, close: () => void): void {
  const t = c.querySelector<HTMLElement>('.k7-composer__text');
  if (!t) return;
  let shown = false, menu: HTMLElement | null = null;
  const trigger = src.trigger ?? '@';
  const pattern = new RegExp('(^|\\s)' + trigger.replace(/[$^\\/.*+?()[\]{}|]/g, '\\$&') + '([\\w.:/-]*)$');
  let asked = 0, dismissed = -1;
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
    if (q?.from !== dismissed) dismissed = -1;
    if (!q) { hide(); return; }
    if (q.from === dismissed) return;
    if (src.query) {
      const n = ++asked;
      void src.query(q.query).then((rows) => { const now = typing(); if (n === asked && now?.query === q.query && now.from !== dismissed) show(now, rows); }, () => { if (n === asked) hide(); });
      return;
    }
    show(q, src.entries().filter((e) => e.value.toLowerCase().startsWith(q.query) || e.label.toLowerCase().startsWith(q.query)));
  });
  const show = (q: NonNullable<ReturnType<typeof typing>>, rows: readonly { value: string; label: string; desc?: string; leadHTML?: string; icon?: string }[]): void => {
    const none = !rows.length ? src.none?.() : undefined;
    if (!rows.length && !none) { hide(); return; }
    const foot = src.foot?.();
    if (shown) { shown = false; close(); }
    const back = (): void => { caretTo(t, q.node, q.to); };
    menu = open(c.querySelector<HTMLElement>('.k7-composer__box') ?? c, {
      label: src.label,
      entries: [{ heading: src.label }, ...rows.map((e) => ({ label: e.label, value: e.value, ...(e.desc ? { desc: e.desc } : {}), ...(e.leadHTML ? { leadHTML: e.leadHTML } : e.icon ? { icon: e.icon } : {}) })), ...(none ? [{ heading: none }] : []), ...(foot ? ['-', { heading: foot }] : [])],
      onSelect: (v) => {
        shown = false;
        const now = typing() ?? q;
        const text = now.node.textContent ?? '';
        composerRemember(t, 'edit');
        const put = src.write ? src.write(v) : trigger + v + ' ';
        now.node.textContent = text.slice(0, now.from) + put + text.slice(now.to);
        caretTo(t, now.node, now.from + put.length);
        t.dispatchEvent(new Event('input', { bubbles: true }));
      },
      onClose: () => {
        if (!shown) return;
        shown = false; dismissed = q.from;
        if (menu?.contains(document.activeElement)) back();
      }
    });
    shown = !!menu;
    menu?.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('[data-kit~="MenuRow"]')) e.preventDefault(); });
    menu?.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Backspace' || (e.key.length === 1 && e.key !== ' '))) { e.stopImmediatePropagation(); back(); } }, true);
  };
  t.addEventListener('keydown', (e) => {
    if (!shown) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.key === 'ArrowDown') { const first = menu?.querySelector<HTMLElement>('[data-kit~="MenuRow"]'); if (first) { e.preventDefault(); first.focus(); } }
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { const first = menu?.querySelector<HTMLElement>('[data-kit~="MenuRow"]'); if (first) { e.preventDefault(); e.stopPropagation(); first.click(); } }
  }, true);
  t.addEventListener('blur', () => { setTimeout(() => { const a = document.activeElement; if (a !== t && !a?.closest('.k7-menu[data-floating]')) hide(); }, 0); });
}
