import { el } from '../../core/dom';
import { read, write } from '../../core/frame';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { Bot } from '../../data';
import { S } from './model';

const RUNS = new WeakMap<object, { asked: Set<string>; reading: Set<string>; ended: Set<string> }>();
const run = (): { asked: Set<string>; reading: Set<string>; ended: Set<string> } => {
  const key = data().bots as object; let r = RUNS.get(key);
  if (!r) { r = { asked: new Set(), reading: new Set(), ended: new Set() }; RUNS.set(key, r); }
  return r;
};
export const reading = (id: string): boolean => run().reading.has(id);
export function readLatest(id: string, redraw: () => void): void {
  const latest = data().bots.sessions?.latest, r = run();
  if (!latest || r.asked.has(id)) return;
  r.asked.add(id); r.reading.add(id);
  if (S.sel === id && S.log?.querySelector('.bt-empty')) redraw();
  void latest(id).finally(() => { r.reading.delete(id); if (S.sel === id && S.log?.querySelector('[data-reading]')) redraw(); });
}
export function readingLine(b: Bot): HTMLElement {
  const box = el('div', { class: 'bt-reading', 'data-reading': '' });
  box.innerHTML = kit.html.statusLine({ kind: 'bot', bot: b, phrase: 'Reading your conversation', working: true });
  return box;
}
export function wireHistory(log: HTMLElement, scroll: HTMLElement): void {
  log.addEventListener('click', (e) => {
    const go = (e.target as Element).closest<HTMLButtonElement>('[data-again] [data-line]'), text = go?.closest<HTMLElement>('[data-again]')?.dataset['again'];
    if (!go || !text || !S.sel) return;
    go.disabled = true;
    data().bots.send(S.sel, text, 'bots');
  });
  let busy = false;
  scroll.addEventListener('scroll', () => { read(() => {
    const older = data().bots.sessions?.older, id = S.sel;
    if (busy || !older || !id || run().ended.has(id) || S.view !== 'bot' || scroll.scrollTop > scroll.clientHeight / 2) return;
    busy = true;
    const fromEnd = scroll.scrollHeight - scroll.scrollTop;
    void older(id).then((more) => {
      if (!more) { run().ended.add(id); return; }
      requestAnimationFrame(() => { read(() => { const top = scroll.scrollHeight - fromEnd; write(() => { if (S.sel === id) { scroll.scrollTop = top; S.end?.release(); S.place?.mark(); } }); }); });
    }, () => undefined).finally(() => { busy = false; });
  }); }, { passive: true });
}
