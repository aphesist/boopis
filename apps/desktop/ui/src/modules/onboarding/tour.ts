import { kit, markHTML, modelMark } from '@boopis/ui';
import { CAREFUL } from '../../data/session-s0';
import type { CarefulStep } from '../../data/session-s0';
import { recordedRead } from './try-it';
import { liveTry, TYPE_MS } from './try-live';
import { tokenMs } from '../../core/dom';

export interface Beat { id: 'arrive' | 'list' | 'composer' | 'chips'; at: 'centre' | 'list' | 'composer'; lit: 'canvas' | 'list' | 'composer'; title: string; line: string }
export const BEATS: readonly Beat[] = [
  { id: 'arrive', at: 'centre', lit: 'canvas', title: 'This is Sessions', line: 'You build here with an agent, in a project folder.' },
  { id: 'list', at: 'list', lit: 'list', title: 'Your sessions', line: 'Each one works in its own worktree of your folder.' },
  { id: 'composer', at: 'composer', lit: 'composer', title: 'Say what should change', line: 'I read your draft first and mark what I’d ask you later.' },
  { id: 'chips', at: 'centre', lit: 'canvas', title: 'Each session’s settings', line: 'Its folder, its model and how careful the agent is.' }
];
const TOUR_PARTS = BEATS.length + 2;
export const beatMs = (b: Beat): number => Math.max(3600, 1400 + (b.title.length + b.line.length) * 45);

export function beatHTML(i: number, model: string | null, careful: CarefulStep): { hello: string; lede: string; row: string; after: string } {
  const b = BEATS[i] ?? BEATS[0] as Beat;
  const sel = (o: Parameters<typeof kit.html.selectorItem>[0]): string => kit.html.selectorItem({ variant: 'launch', ...o, attrs: { tabindex: '-1', 'aria-disabled': 'true' } });
  const row = b.id !== 'chips' ? '' : sel({ label: 'Folder', value: 'An example project', icon: 'folder' }) +
    (model ? sel({ label: 'Model', value: modelMark.short(model) || model, leadHTML: markHTML(model, { size: 14, label: false }) }) : '') +
    sel({ label: 'How careful', value: CAREFUL[careful].name, icon: 'shield' });
  return { hello: b.title, lede: b.line, row, after: progressHTML(i) };
}
export const carefulCount = (name: string, n: number): string => 'Going on with ' + name + ' in ' + String(n) + ' s';
export const progressHTML = (i: number): string => '<div class="hx-tour__progress">' + kit.html.progress({ value: (i + 1) / TOUR_PARTS, label: 'Getting started' }) + '</div>';

export function showDraft(slot: HTMLElement, reduced: boolean, done: () => void): () => void {
  const live = liveTry({ recording: true, reduced, read: (req) => Promise.resolve(recordedRead(req)), first: () => undefined, picked: () => undefined });
  const own = [...slot.children] as HTMLElement[], timers: number[] = [], later = (ms: number, f: () => void): void => { timers.push(window.setTimeout(f, ms)); };
  for (const e of own) e.hidden = true;
  live.node.classList.add('hx-tour__try'); live.node.setAttribute('inert', ''); slot.append(live.node);
  const hold = tokenMs('--dur-hold', 1000), marks = (): HTMLElement[] => [...live.node.querySelectorAll<HTMLElement>('[data-kit~="Mark"]')];
  let tries = 0;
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
export function writeIn(el: HTMLElement, words: string, reduced: boolean, done: () => void): () => void {
  let n = 0;
  if (reduced) { el.textContent = words; done(); return () => undefined; }
  el.textContent = '';
  const timer = window.setInterval(() => { n += 1; el.textContent = words.slice(0, n); if (n >= words.length) { window.clearInterval(timer); done(); } }, TYPE_MS);
  return () => { window.clearInterval(timer); };
}
