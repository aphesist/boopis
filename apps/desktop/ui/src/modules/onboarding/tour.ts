/* The first run's walk through Sessions (owner, 15 Dec: "make the sessions bot talk to him, guide him"): the mark goes to each part of the
   screen it talks about, that part is lit and the rest quiet, and one short line says what it is. It plays by itself; a press hurries it. */
import { kit, markHTML, modelMark } from '@boopis/ui';
import { CAREFUL } from '../../data/session-s0';
import type { CarefulStep } from '../../data/session-s0';
import { recordedRead } from './try-it';
import { liveTry, TYPE_MS } from './try-live';
import { tokenMs } from '../../core/dom';

/** a beat: where the mark stands (`at`), what is lit, its heading and its one line */
export interface Beat { id: 'arrive' | 'list' | 'composer' | 'chips'; at: 'centre' | 'list' | 'composer'; lit: 'canvas' | 'list' | 'composer'; title: string; line: string }
export const BEATS: readonly Beat[] = [
  { id: 'arrive', at: 'centre', lit: 'canvas', title: 'This is Sessions', line: 'You build here with an agent, in a project folder.' },
  { id: 'list', at: 'list', lit: 'list', title: 'Your sessions', line: 'Each one works in its own worktree of your folder.' },
  { id: 'composer', at: 'composer', lit: 'composer', title: 'Say what should change', line: 'I read your draft first and mark what I’d ask you later.' },
  { id: 'chips', at: 'centre', lit: 'canvas', title: 'Each session’s settings', line: 'Its folder, its model and how careful the agent is.' }
];
/** the walk's parts: the four beats, how careful, the hand-off */
const TOUR_PARTS = BEATS.length + 2;
/** how long a beat stands: long enough to read its words (a floor, then by their length) */
export const beatMs = (b: Beat): number => Math.max(3600, 1400 + (b.title.length + b.line.length) * 45);

/** a beat on the canvas: its heading, its line, the chips as they look (an example folder, the model if one is connected), and the walk's
    quiet progress */
export function beatHTML(i: number, model: string | null, careful: CarefulStep): { hello: string; lede: string; row: string; after: string } {
  const b = BEATS[i] ?? BEATS[0] as Beat;
  const sel = (o: Parameters<typeof kit.html.selectorItem>[0]): string => kit.html.selectorItem({ variant: 'launch', ...o, attrs: { tabindex: '-1', 'aria-disabled': 'true' } });
  const row = b.id !== 'chips' ? '' : sel({ label: 'Folder', value: 'An example project', icon: 'folder' }) +
    (model ? sel({ label: 'Model', value: modelMark.short(model) || model, leadHTML: markHTML(model, { size: 14, label: false }) }) : '') +
    sel({ label: 'How careful', value: CAREFUL[careful].name, icon: 'shield' });
  return { hello: b.title, lede: b.line, row, after: progressHTML(i) };
}
/** how careful's quiet line: it keeps the chosen level and goes on by itself in `n` seconds */
export const carefulCount = (name: string, n: number): string => 'Going on with ' + name + ' in ' + String(n) + ' s';
/** the walk's place, a thin line under the words: part `i` of TOUR_PARTS */
export const progressHTML = (i: number): string => '<div class="hx-tour__progress">' + kit.html.progress({ value: (i + 1) / TOUR_PARTS, label: 'Getting started' }) + '</div>';

/** the composer's beat shows what a mark is for, on Try it's own recorded composer (try-live.ts), in place of the session's: the example
    written in, its marks, then its last mark opens its readings (the same menu), one is picked and the line says what travels with it.
    Example only, nothing sent; `done` once it is all shown. Reduced motion: the same steps at the same times, with no motion of their own */
export function showDraft(slot: HTMLElement, reduced: boolean, done: () => void): () => void {
  const live = liveTry({ recording: true, reduced, read: (req) => Promise.resolve(recordedRead(req)), first: () => undefined, picked: () => undefined });
  const own = [...slot.children] as HTMLElement[], timers: number[] = [], later = (ms: number, f: () => void): void => { timers.push(window.setTimeout(f, ms)); };
  for (const e of own) e.hidden = true;
  live.node.classList.add('hx-tour__try'); live.node.setAttribute('inert', ''); slot.append(live.node);
  const hold = tokenMs('--dur-hold', 1000), marks = (): HTMLElement[] => [...live.node.querySelectorAll<HTMLElement>('[data-kit~="Mark"]')];
  let tries = 0;
  /* once the draft is written and its marks are drawn: the last mark (what "ship it" means) opens, a hold later its reading is picked */
  const ready = (): void => {
    const m = marks(), last = m[m.length - 1];
    if ((m.length < 2 || !last) && ++tries < 80) { later(100, ready); return; }
    if (!last) { done(); return; }
    later(hold / 2, () => { live.node.querySelector('[data-kit~="Composer"]')?.dispatchEvent(new CustomEvent('ui:mark', { detail: { el: last, text: last.textContent, kind: last.getAttribute('data-ff') }, bubbles: true })); });
    later(hold / 2 + hold * 1.5, () => { document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="pr"]')?.click(); });
    later(hold / 2 + hold * 1.5 + hold * 1.5, done);
  };
  later(0, ready);
  return () => { for (const t of timers) window.clearTimeout(t); if (document.querySelector('.k7-menu[data-floating]')) kit.closeMenu(); live.stop(); live.node.remove(); for (const e of own) e.hidden = false; };
}
/** the list's beat: three example rows, drawn with the app's own session row, titled with the new session's three suggestions, arriving
    one by one; plainly examples (no branch, no time), never stored or clickable, gone with the beat */
export function showRows(list: HTMLElement | null, titles: readonly string[], reduced: boolean): () => void {
  if (!list) return () => undefined;
  const box = document.createElement('div');
  box.className = 'k7-list hx-tour__rows'; box.setAttribute('aria-hidden', 'true'); box.setAttribute('inert', '');
  box.innerHTML = titles.map((title) => kit.html.listRow({ variant: 'session', title, attrs: { tabindex: '-1', 'aria-selected': null } })).join('');
  list.append(box);
  const beat = tokenMs('--dur-3', 300), y = 'translateY(' + (getComputedStyle(box).getPropertyValue('--sp-1').trim() || '4px') + ')';
  if (!reduced && typeof box.animate === 'function') [...box.children].forEach((r, i) => { const at = beat + i * beat; r.animate([{ opacity: 0, transform: y }, { opacity: 1, transform: 'none' }], { duration: tokenMs('--dur-2', 200), delay: at, easing: getComputedStyle(box).getPropertyValue('--ease-out').trim() || 'ease-out', fill: 'backwards' }); });
  return () => { box.remove(); };
}
/** the walk's one writer: `words` written into `el` at Try it's pace (TYPE_MS), `done` once they are all there; reduced motion: at once */
export function writeIn(el: HTMLElement, words: string, reduced: boolean, done: () => void): () => void {
  let n = 0;
  if (reduced) { el.textContent = words; done(); return () => undefined; }
  el.textContent = '';
  const timer = window.setInterval(() => { n += 1; el.textContent = words.slice(0, n); if (n >= words.length) { window.clearInterval(timer); done(); } }, TYPE_MS);
  return () => { window.clearInterval(timer); };
}
