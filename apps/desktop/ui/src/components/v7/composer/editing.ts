import { wireListening } from './listening';
import { caretUnits, isChip, keepCaret, placeCaret, TEXT } from './caret';
import { isMac } from '../../../core/dom';
import { emit } from '../events';
import { announce } from '../../announce';

const textOf = (c: HTMLElement): HTMLElement | null => (c.matches(TEXT) ? c : c.querySelector<HTMLElement>(TEXT));
function said(t: HTMLElement): string {
  let out = '';
  const walk = (p: Node): void => {
    for (const k of p.childNodes) {
      if (k.nodeType === 3) out += k.textContent ?? '';
      else if (isChip(k)) out += k.textContent || '\u0001' + (k.getAttribute('data-att') ?? k.getAttribute('data-tip') ?? '');
      else walk(k);
    }
  };
  walk(t);
  return out;
}

interface Snap { html: string; caret: number; said: string }
interface History { past: Snap[]; future: Snap[]; kind: string; at: number }
const HIST = new WeakMap<HTMLElement, History>();
const KEEP = 100, GATHER_MS = 1000;
const hist = (t: HTMLElement): History => { let h = HIST.get(t); if (!h) HIST.set(t, (h = { past: [], future: [], kind: '', at: 0 })); return h; };
const snap = (t: HTMLElement): Snap => { const c = caretUnits(t); return { html: t.innerHTML, caret: c < 0 ? Number.MAX_SAFE_INTEGER : c, said: said(t) }; };
export function composerRemember(c: HTMLElement, kind: 'type' | 'delete' | 'edit' = 'edit'): void {
  const t = textOf(c); if (!t) return;
  const h = hist(t), now = Date.now();
  if (kind !== 'edit' && kind === h.kind && now - h.at < GATHER_MS) { h.at = now; return; }
  const s = snap(t), last = h.past[h.past.length - 1];
  h.kind = kind; h.at = now; h.future.length = 0;
  if (last && last.said === s.said) return;
  h.past.push(s);
  if (h.past.length > KEEP) h.past.shift();
}
export function composerUndo(c: HTMLElement, back = true): boolean {
  const t = textOf(c); if (!t) return false;
  const h = hist(t), from = back ? h.past : h.future, to = back ? h.future : h.past, now = snap(t);
  let s = from.pop();
  while (s && s.said === now.said) s = from.pop();
  if (!s) return false;
  to.push(now); h.kind = '';
  t.innerHTML = s.html;
  placeCaret(t, s.caret);
  t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: back ? 'historyUndo' : 'historyRedo' }));
  return true;
}
export function composerForget(c: HTMLElement): void { const t = textOf(c); if (t) HIST.delete(t); }
export function composerSet(c: HTMLElement, text: string): void {
  const t = textOf(c); if (!t) return;
  composerRemember(t, 'edit');
  t.textContent = text;
  placeCaret(t, Number.MAX_SAFE_INTEGER);
  t.dispatchEvent(new Event('input', { bubbles: true }));
}

export function composerType(c: HTMLElement, text: string): void {
  const t = textOf(c); if (!t) return;
  composerRemember(t, 'edit');
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  const r = sel && sel.rangeCount && t.contains(sel.anchorNode) && !isChip(sel.anchorNode?.parentElement?.closest('[contenteditable="false"]')) ? sel.getRangeAt(0) : null;
  const node = document.createTextNode(text);
  if (r) { r.deleteContents(); r.insertNode(node); } else t.append(node);
  const after = document.createRange(); after.setStart(node, text.length); after.collapse(true);
  sel?.removeAllRanges(); sel?.addRange(after);
  reveal(t);
  t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}
function reveal(t: HTMLElement): void {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || typeof r.getBoundingClientRect !== 'function' || t.scrollHeight <= t.clientHeight) return;
  const c = r.getBoundingClientRect(), box = t.getBoundingClientRect();
  if (c.bottom > box.bottom) t.scrollTop += c.bottom - box.bottom; else if (c.top < box.top && c.height) t.scrollTop -= box.top - c.top;
}
function chipBeside(t: HTMLElement, side: 'before' | 'after'): HTMLElement | null {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !sel.anchorNode || !t.contains(sel.anchorNode)) return null;
  let n: Node = sel.anchorNode, off = sel.anchorOffset;
  if (n.nodeType === 3) {
    if (side === 'before' ? off > 0 : off < (n.textContent ?? '').length) return null;
  } else {
    const k = n.childNodes[side === 'before' ? off - 1 : off];
    if (k) return isChip(k) ? k : k.nodeType === 3 && !(k.textContent ?? '') ? next(k, side, t) : null;
    if (n === t) return null;
  }
  return next(n, side, t);
  function next(from: Node, dir: 'before' | 'after', root: HTMLElement): HTMLElement | null {
    let at: Node | null = from;
    while (at && at !== root) {
      const sib: Node | null = dir === 'before' ? at.previousSibling : at.nextSibling;
      if (!sib) { at = at.parentNode; continue; }
      if (isChip(sib)) return sib;
      if (sib.nodeType === 3 && !(sib.textContent ?? '')) { at = sib; continue; }
      return null;
    }
    return null;
  }
}

export type DictationState =
  | { kind: 'preparing'; done: number; total: number }
  | { kind: 'listening' }
  | { kind: 'level'; level: number }
  | { kind: 'partial'; text: string }
  | { kind: 'final'; text: string }
  | { kind: 'error'; reason: string; retry?: boolean };
export type DictationPhase = 'preparing' | 'listening' | 'transcribing';
interface Mic { say(ev: DictationState): void; turn(on: boolean): void }
const MICS = new WeakMap<HTMLElement, Mic>();
const micOf = (c: HTMLElement): Mic | undefined => { const root = c.matches('.k7-composer') ? c : c.querySelector<HTMLElement>('.k7-composer'); return root ? MICS.get(root) : undefined; };
export function composerDictation(c: HTMLElement, ev: DictationState): void { micOf(c)?.say(ev); }
export function composerDictate(c: HTMLElement, on: boolean): void { micOf(c)?.turn(on); }
const mb = (bytes: number): number => Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1048576));
export const preparingWords = (done: number, total: number): string => 'Getting the speech model' + (total > 0 ? ' ' + mb(Math.min(done, total)) + ' of ' + mb(total) + ' MB' : '');

const HOLD_TALK = 400;
const LAST_WORDS = 3000;
function wireMic(c: HTMLElement, t: HTMLElement, mic: HTMLButtonElement): void {
  const rest = { label: mic.getAttribute('aria-label') ?? 'Dictate', ph: null as string | null };
  const listen = wireListening(c);
  let before: string | null = null, saidDone = '', saidNow = '';
  let pressAt = 0, pressStarted = false, keyAt = 0;
  let phase: DictationPhase = 'listening', prep = '', hearing: Text | null = null, shown = '';
  let tail: ReturnType<typeof setTimeout> | null = null, fresh = false, starting = false;
  const on = (): boolean => mic.getAttribute('aria-pressed') === 'true';
  const who = (): string => { const w = c.getAttribute('data-hears'); return w ? w + ' is listening' : 'Listening'; };
  const words = (): string => (phase === 'preparing' ? prep : who());
  const paint = (): void => {
    const v = on();
    if (!v && tail === null) { phase = 'listening'; prep = ''; hearing = null; }
    if (v !== c.hasAttribute('data-listening')) {
      if (v) { before = t.innerHTML; saidDone = ''; saidNow = ''; listen?.start(); } else { listen?.stop(); before = null; }
    }
    c.toggleAttribute('data-listening', v);
    if (v || tail !== null) c.setAttribute('data-dictation', phase); else c.removeAttribute('data-dictation');
    const label = v ? 'Stop listening' : rest.label;
    if (mic.getAttribute('aria-label') !== label) { mic.setAttribute('aria-label', label); mic.setAttribute('data-tip', label); }
    if (v) { if (rest.ph === null) rest.ph = t.getAttribute('data-placeholder') ?? ''; shown = words(); t.setAttribute('data-placeholder', shown); }
    else if (rest.ph !== null) { if (t.getAttribute('data-placeholder') === shown) t.setAttribute('data-placeholder', rest.ph); rest.ph = null; }
  };
  const off = (): boolean => c.hasAttribute('data-mic-off');
  const sayOff = (): void => { emit(c, 'ui:dictate-unavailable', {}); };
  const letGo = (): void => {
    if (tail === null) return;
    clearTimeout(tail); tail = null;
    if (hearing?.isConnected) hear(hearing.data, true);
    hearing = null; paint();
  };
  const wait = (): void => { if (tail !== null) clearTimeout(tail); tail = setTimeout(letGo, LAST_WORDS); };
  const set = (v: boolean, mode: 'toggle' | 'hold' = 'toggle'): void => {
    if (v === on()) return;
    if (v && off()) return;
    if (v) { fresh = tail !== null; letGo(); }
    starting = v;
    const go = emit(c, 'ui:dictate', { on: v, mode: v ? mode : null }, true);
    starting = false;
    if (!go) return;
    if (!v && phase !== 'preparing') { phase = 'transcribing'; wait(); }
    mic.setAttribute('aria-pressed', String(v));
    paint();
    announce(v ? who() : 'Stopped listening');
  };
  const hear = (text: string, done: boolean): void => {
    const sel = typeof getSelection === 'function' ? getSelection() : null;
    const inText = !!sel && sel.rangeCount > 0 && t.contains(sel.anchorNode);
    const stood = !!hearing && hearing.isConnected, atEnd = stood && !!sel && sel.isCollapsed && sel.anchorNode === hearing && sel.anchorOffset === hearing?.length;
    if (!hearing || !hearing.isConnected) {
      composerRemember(t, 'edit');
      hearing = document.createTextNode('');
      if (inText && sel) { const r = sel.getRangeAt(0); r.deleteContents(); r.insertNode(hearing); } else t.append(hearing);
      const before = hearing.previousSibling?.textContent ?? '';
      hearing.data = before && !/\s$/.test(before) ? ' ' : '';
      hearing.splitText(hearing.length);
      hearing = hearing.nextSibling as Text;
    }
    const follow = inText && !!sel && (on() || !stood || atEnd);
    hearing.data = text;
    if (follow && sel) sel.collapse(hearing, hearing.length);
    if (done) {
      const after = hearing.nextSibling?.textContent ?? '';
      if (after && !/^\s/.test(after)) { hearing.data += ' '; if (follow && sel) sel.collapse(hearing, hearing.length); }
      hearing = null; t.normalize(); t.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  MICS.set(c, {
    turn(v) { set(v); },
    say(ev) {
      if (starting) { if (ev.kind === 'listening' || ev.kind === 'preparing') fresh = false; return; }
      if (!on()) {
        if (tail === null || ev.kind === 'level') return;
        if (ev.kind === 'final') { if (!hearing || hearing.isConnected) hear(ev.text, true); hearing = null; letGo(); }
        else if (ev.kind === 'error') { letGo(); announce(ev.reason); }
        else wait();
        return;
      }
      if (fresh) { if (ev.kind === 'partial' || ev.kind === 'final') return; fresh = false; }
      const was = phase;
      if (ev.kind === 'level') { listen?.level(ev.level); return; }
      if (ev.kind === 'error') { set(false); letGo(); announce(ev.reason); return; }
      if (ev.kind === 'partial') { saidNow = ev.text; listen?.words(saidDone + ' ' + saidNow); }
      else if (ev.kind === 'final') { saidDone = (saidDone + ' ' + ev.text).trim(); saidNow = ''; listen?.words(saidDone); }
      if (ev.kind === 'preparing') { phase = 'preparing'; prep = preparingWords(ev.done, ev.total); }
      else if (ev.kind === 'listening') phase = 'listening';
      else if (ev.kind === 'partial') { phase = 'transcribing'; hear(ev.text, false); }
      else { hear(ev.text, true); phase = 'listening'; }
      paint();
      if (phase !== was && phase !== 'transcribing') announce(phase === 'preparing' ? 'Getting the speech model' : who());
    }
  });
  new MutationObserver(paint).observe(mic, { attributes: true, attributeFilter: ['aria-pressed'] });
  mic.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { mic.setPointerCapture?.(e.pointerId); } catch { }
    if (off()) return;
    pressAt = Date.now(); pressStarted = !on();
    if (pressStarted) set(true, 'hold');
  });
  const release = (): void => {
    if (!pressAt) return;
    const held = Date.now() - pressAt >= HOLD_TALK;
    pressAt = 0;
    if (!pressStarted || held) set(false);
  };
  mic.addEventListener('pointerup', release);
  mic.addEventListener('pointercancel', release);
  mic.addEventListener('click', (e) => { if (off()) { if (on()) set(false); else sayOff(); return; } if (e.detail === 0) set(!on()); });
  const cancel = (): void => {
    const was = before;
    set(false);
    if (tail !== null) { clearTimeout(tail); tail = null; }
    hearing = null;
    if (was !== null && t.innerHTML !== was) { t.innerHTML = was; t.dispatchEvent(new Event('input', { bubbles: true })); }
    paint();
  };
  for (const b of c.querySelectorAll<HTMLElement>('[data-listen]')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); });
    b.addEventListener('click', () => { if (b.dataset['listen'] === 'cancel') cancel(); else set(false); });
  }
  c.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && on()) { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (e.key === 'Enter' && !e.shiftKey && on()) { e.preventDefault(); e.stopPropagation(); set(false); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== 'KeyV') return;
    e.preventDefault();
    if (e.repeat) return;
    if (on()) { set(false); keyAt = 0; return; }
    if (off()) { sayOff(); return; }
    set(true, 'hold'); keyAt = Date.now();
    const up = (u: KeyboardEvent): void => {
      if (u.code !== 'KeyV') return;
      removeEventListener('keyup', up, true);
      if (keyAt && Date.now() - keyAt >= HOLD_TALK) set(false);
      keyAt = 0;
    };
    addEventListener('keyup', up, true);
  });
  paint();
}

export function composerDropping(c: HTMLElement, on: boolean): void {
  const root = c.matches('.k7-composer') ? c : c.querySelector<HTMLElement>('.k7-composer');
  if (root && root.hasAttribute('data-drop') !== on) root.toggleAttribute('data-drop', on);
}
const carriesFiles = (d: DataTransfer | null | undefined): boolean => !!d && [...(d.types ?? [])].includes('Files');
function wireFiles(c: HTMLElement, t: HTMLElement): void {
  c.addEventListener('dragenter', (e) => { if (carriesFiles(e.dataTransfer)) { e.preventDefault(); composerDropping(c, true); } });
  c.addEventListener('dragover', (e) => { if (!carriesFiles(e.dataTransfer)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; composerDropping(c, true); });
  c.addEventListener('dragleave', (e) => { if (!c.contains(e.relatedTarget as Node | null)) composerDropping(c, false); });
  c.addEventListener('drop', (e) => {
    composerDropping(c, false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    emit(c, 'ui:files', { files, via: 'drop' });
  });
  t.addEventListener('paste', (e) => {
    const d = e.clipboardData, files = [...(d?.files ?? [])];
    e.preventDefault();
    if (files.length) { emit(c, 'ui:files', { files, via: 'paste' }); return; }
    const text = d?.getData('text/plain') ?? '';
    if (text) composerType(t, text);
  });
}

export function wireComposerEditing(c: HTMLElement): void {
  const t = textOf(c); if (!t) return;
  t.addEventListener('beforeinput', (e) => {
    const ie = e as InputEvent, it = ie.inputType;
    if (it === 'historyUndo' || it === 'historyRedo') { e.preventDefault(); composerUndo(t, it === 'historyUndo'); return; }
    if (ie.isComposing || it === 'insertCompositionText') return;
    composerRemember(t, it === 'insertText' && !!ie.data && !/\s/.test(ie.data) ? 'type' : /^delete(Content|Word|Soft)/.test(it) ? 'delete' : 'edit');
  });
  keepCaret(t);
  t.addEventListener('compositionstart', () => { composerRemember(t, 'edit'); });
  t.addEventListener('keydown', (e) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.code === 'KeyZ') { e.preventDefault(); composerUndo(t, !e.shiftKey); return; }
    if (!isMac && e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyY') { e.preventDefault(); composerUndo(t, false); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && !mod && !e.altKey && !e.isComposing && !e.defaultPrevented) {
      const chip = chipBeside(t, e.key === 'Backspace' ? 'before' : 'after');
      if (!chip) return;
      e.preventDefault();
      composerRemember(t, 'edit');
      const units = caretUnits(t) - (e.key === 'Backspace' ? 1 : 0);
      chip.remove(); t.normalize();
      placeCaret(t, units);
      t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: e.key === 'Backspace' ? 'deleteContentBackward' : 'deleteContentForward' }));
    }
  });
  wireFiles(c, t);
  const mic = c.querySelector<HTMLButtonElement>('[data-mic]');
  if (mic) wireMic(c, t, mic);
}
