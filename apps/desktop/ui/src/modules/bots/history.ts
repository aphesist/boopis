/* A bot's chat read back after a relaunch (host/live/bot-history.ts): while its latest conversation is read the thread shows the kit's
   status line, never the empty state; a message the bot did not get to answer can be asked again; scrolled up, the page before comes in. */
import { el } from '../../core/dom';
import { read, write } from '../../core/frame';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { Bot } from '../../data';
import { S } from './model';

/* per provider (one run of the app's data): which bots' latest conversations were asked for, which are being read, which have no more */
const RUNS = new WeakMap<object, { asked: Set<string>; reading: Set<string>; ended: Set<string> }>();
const run = (): { asked: Set<string>; reading: Set<string>; ended: Set<string> } => {
  const key = data().bots as object; let r = RUNS.get(key);
  if (!r) { r = { asked: new Set(), reading: new Set(), ended: new Set() }; RUNS.set(key, r); }
  return r;
};
/** the bot's latest conversation is being read now */
export const reading = (id: string): boolean => run().reading.has(id);
/** the first time a bot's chat is shown in a run, its latest conversation is read back; `redraw` draws the chat again around the read */
export function readLatest(id: string, redraw: () => void): void {
  const latest = data().bots.sessions?.latest, r = run();
  if (!latest || r.asked.has(id)) return;
  r.asked.add(id); r.reading.add(id);
  if (S.sel === id && S.log?.querySelector('.bt-empty')) redraw();   /* its empty chat gives way to the reading line */
  void latest(id).finally(() => { r.reading.delete(id); if (S.sel === id && S.log?.querySelector('[data-reading]')) redraw(); });
}
/** what the thread shows while it is read: the bot's own status line, working */
export function readingLine(b: Bot): HTMLElement {
  const box = el('div', { class: 'bt-reading', 'data-reading': '' });
  box.innerHTML = kit.html.statusLine({ kind: 'bot', bot: b, phrase: 'Reading your conversation', working: true });
  return box;
}
/** Ask again on the line under a message the bot did not get to answer, and the page before as the person scrolls to the top */
export function wireHistory(log: HTMLElement, scroll: HTMLElement): void {
  log.addEventListener('click', (e) => {
    const go = (e.target as Element).closest<HTMLButtonElement>('[data-again] [data-line]'), text = go?.closest<HTMLElement>('[data-again]')?.dataset['again'];
    if (!go || !text || !S.sel) return;
    go.disabled = true;
    data().bots.send(S.sel, text, 'bots');
  });
  let busy = false;
  /* the reads wait for the frame's read pass (core/frame.ts), never in the scroll itself */
  scroll.addEventListener('scroll', () => { read(() => {
    const older = data().bots.sessions?.older, id = S.sel;
    if (busy || !older || !id || run().ended.has(id) || S.view !== 'bot' || scroll.scrollTop > scroll.clientHeight / 2) return;
    busy = true;
    const fromEnd = scroll.scrollHeight - scroll.scrollTop;
    /* the page is drawn above (the thread drawn again, room.ts); after its own placing, the place the person was reading is kept */
    void older(id).then((more) => {
      if (!more) { run().ended.add(id); return; }
      requestAnimationFrame(() => { read(() => { const top = scroll.scrollHeight - fromEnd; write(() => { if (S.sel === id) { scroll.scrollTop = top; S.end?.release(); S.place?.mark(); } }); }); });
    }, () => undefined).finally(() => { busy = false; });
  }); }, { passive: true });
}
