/* The light pass's shared primitives (PLAN §8 P2), each shown working: the layout scheduler's passes, flip, presence, live
   patching (a dialog's presence is the kit/dialog story's). */
import { kit } from '@boopis/ui';
import { read, write } from '../../../core/frame';
import { patch } from '../../../core/morph';
import { fill, frames, settled, stage } from '../../story';
import type { Story } from '../../types';

const cmp = (id: string, title: string, covers: string[], states: Story['states']): Story => ({ id: 'components/' + id, title, area: 'components', kind: 'component', covers, states });
const el = (tag: string, cls: string, text = ''): HTMLElement => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
const bar = (w: number): HTMLElement => { const b = el('div', 'lab-bar'); b.style.cssText = 'height:8px;margin:4px 0;border-radius:4px;background:var(--accent);width:' + String(w) + 'px'; return b; };

/* bars measured in a read pass and grown in the write pass, then measured again after the engine laid them out: the log is the order */
async function passes(root: HTMLElement, n: number): Promise<void> {
  const bars = Array.from({ length: n }, (_, i) => bar(40 + 12 * (i % 9)));
  const log = el('ol', 'lab-log'), rows: string[] = [];
  log.style.cssText = 'margin:8px 0 0;padding-inline-start:20px;font:var(--fs-s)/var(--lh-s) var(--sans);color:var(--text-dim)';
  fill(root, ...bars, log);
  let pass = '', count = 0;
  const say = (p: string): void => { if (p !== pass) { if (pass) rows.push(pass + ' ×' + String(count)); pass = p; count = 0; } count++; };
  await new Promise<void>((done) => {
    for (const [i, b] of bars.entries()) {
      read(() => {
        say('read in the frame'); const w = b.offsetWidth;
        write(() => {
          say('write in the frame'); b.style.width = String(w + 24) + 'px';
          read(() => { say('read after layout'); const w2 = b.offsetWidth; write(() => { say('write after layout'); b.title = String(w2); if (i === n - 1) done(); }); });
        });
      });
    }
  });
  say('');
  for (const r of rows) log.append(el('li', '', r));
  await frames(2);
}

/* rows that trade places: each springs from its old box to its new one; a second change mid-way goes on from where the rows are */
const NAMES = ['atlas', 'iris', 'moss', 'kai', 'nina', 'orla'];
function rows(root: HTMLElement, names: readonly string[], wrap = false): { box: HTMLElement; items: HTMLElement[] } {
  const box = el('div', 'lab-flip');
  box.style.cssText = 'display:flex;gap:var(--sp-2);' + (wrap ? 'flex-wrap:wrap' : 'flex-direction:column');
  const items = names.map((n) => { const r = el('div', 'lab-flip-row', n); r.style.cssText = 'padding:var(--sp-2) var(--sp-3);border-radius:var(--r-card);background:var(--bg-3);color:var(--text)'; return r; });
  box.append(...items);
  const move = kit.button({ label: 'Move the last to the top', variant: 'secondary', attrs: { 'data-lab-move': '' } });
  move.addEventListener('click', () => { void kit.flip(items, () => { box.prepend(box.lastElementChild as Node); }); });
  fill(root, move, box);
  return { box, items };
}
function field(root: HTMLElement): { box: HTMLElement; narrow: () => void } {
  const box = el('div', 'lab-hold');
  box.style.cssText = 'display:flex;justify-content:space-between;align-items:center;width:440px;padding:var(--sp-3);box-sizing:border-box;border-radius:var(--r-card);background:var(--bg-3);color:var(--text)';
  box.append(el('span', 'lab-hold-part', 'Ask anything'), kit.button({ label: 'Send', size: 28, attrs: { class: 'k7-btn lab-hold-part' } }));
  const turn = kit.button({ label: 'Narrow or widen', variant: 'secondary', attrs: { 'data-lab-narrow': '' } });
  const go = (): void => { box.style.width = box.style.width === '440px' ? '320px' : '440px'; };
  turn.addEventListener('click', () => { void kit.flip(box, go, { scale: true, hold: '.lab-hold-part' }); });
  fill(root, turn, box);
  return { box, narrow: go };
}
function thread(root: HTMLElement, more = 0): { change: () => Promise<void> } {
  const host = el('div', 'lab-thread'), word = (t: string): HTMLElement => { const p = el('div', 'lab-thread-line'); p.append(el('span', '', t)); return p; };
  host.style.cssText = 'display:flex;flex-direction:column;gap:var(--sp-2);color:var(--text)';
  const card = el('div', 'lab-thread-card');
  card.style.cssText = 'display:flex;flex-direction:column;gap:var(--sp-2);padding:var(--sp-3);border-radius:var(--r-card);background:var(--bg-3)';
  card.append(el('span', '', 'Run the tests?'), el('span', '', 'pnpm test billing'), el('span', '', 'It takes about two minutes.'));
  const receipt = word('You allowed it once'), last = word('moss is replying');
  host.append(word('Everything under src/billing works in cents now.'), card, ...Array.from({ length: more }, (_, i) => word('Step ' + String(i + 1) + ' of ' + String(more))), last);
  const change = (): Promise<void> => kit.rearrange(host, (c) => { const out = card.isConnected && !card.inert, go = out ? card : receipt; c.leave(go); last.before(out ? receipt : card); });
  const go = kit.button({ label: 'Answer or ask again', variant: 'secondary', attrs: { 'data-lab-answer': '' } });
  go.addEventListener('click', () => { void change(); });
  fill(root, go, host);
  return { change };
}
const toTop = (box: HTMLElement) => (): void => { box.prepend(box.lastElementChild as Node); };
const MOVE = [{ name: 'move the last row up', steps: [{ do: 'click', sel: '[data-lab-move]' }], sample: 900 }] as const;

/* a Notice put away and shown again: it enters from scale .97 and opacity 0 and is hidden only once its exit ends */
function shown(root: HTMLElement, n = 1): { toggle: HTMLElement; items: HTMLElement[] } {
  const items = Array.from({ length: n }, (_, i) => kit.notice({ text: n > 1 ? 'Saved the draft, ' + String(i + 1) + ' of ' + String(n) : 'Saved the draft', tone: 'neutral', place: 'composer' }));
  for (const it of items) it.hidden = true;
  const toggle = kit.button({ label: 'Show or put away', variant: 'secondary', attrs: { 'data-lab-toggle': '' } });
  toggle.addEventListener('click', () => { for (const it of items) void kit.presence(it, it.dataset['presence'] !== 'shown' && it.dataset['presence'] !== 'entering'); });
  fill(root, toggle, ...items);
  return { toggle, items };
}
const TOGGLE = [{ name: 'put it away and show it again', steps: [{ do: 'click', sel: '[data-lab-toggle]' }, { do: 'wait', ms: 700 }, { do: 'click', sel: '[data-lab-toggle]' }], sample: 900 }] as const;

/* a mounted list patched to new values: names, states and members change in place; the caption counts the rows that kept their element */
const team = (rows: ReadonlyArray<readonly [string, string]>): string => '<ul class="lab-patch" style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:var(--sp-1)">' +
  rows.map(([n, st]) => '<li data-key="' + n + '" data-state="' + st + '" style="display:flex;justify-content:space-between;gap:var(--sp-3);padding:var(--sp-1) var(--sp-3);border-radius:var(--r-card);background:var(--bg-3);color:var(--text)"><span>' + n + '</span><span style="color:var(--text-dim)">' + st + '</span></li>').join('') + '</ul>';
async function patched(root: HTMLElement, steps: ReadonlyArray<ReadonlyArray<readonly [string, string]>>): Promise<void> {
  const host = el('div', 'lab-patch-host'), cap = el('p', 'lab-patch-cap');
  cap.style.cssText = 'margin:var(--sp-2) 0 0;color:var(--text-dim)';
  host.innerHTML = team(steps[0] ?? []);
  fill(root, host, cap);
  const list = host.firstElementChild as HTMLElement;
  for (const next of steps.slice(1)) {
    const before = new Map([...list.children].map((c) => [c.getAttribute('data-key'), c]));
    patch(list, team(next));
    const kept = [...list.children].filter((c) => before.get(c.getAttribute('data-key')) === c).length;
    const stayed = next.filter(([n]) => before.has(n)).length;
    cap.textContent = 'Kept ' + String(kept) + ' of the ' + String(stayed) + ' rows that stayed';
    await frames(1);
  }
}
const ROWS: ReadonlyArray<readonly [string, string]> = [['atlas', 'idle'], ['iris', 'thinking'], ['moss', 'idle'], ['kai', 'working']];

export default [
  cmp('live-patch', 'Live patching', ['primitive:patch'], {
    typical: stage(['typical'], async ({ root }) => {
      await patched(root, [ROWS, [['atlas', 'working'], ['iris', 'done'], ['moss', 'idle'], ['kai', 'working']], [['atlas', 'working'], ['iris', 'done'], ['kai', 'idle'], ['nina', 'thinking']]]);
    }, { width: 320, note: 'states changed, moss left, nina came: every row that stayed kept its element' }),
    long: stage(['long'], async ({ root }) => {
      const many = (k: number): Array<readonly [string, string]> => Array.from({ length: 30 }, (_, i) => [(NAMES[i % NAMES.length] ?? '') + ' ' + String(i + 1), (i + k) % 3 ? 'idle' : 'working'] as const);
      await patched(root, [many(0), many(1), many(2)]);
    }, { width: 320 })
  }),
  cmp('presence', 'Presence', ['primitive:presence'], {
    typical: stage(['typical'], async ({ root }) => { const s = shown(root); await settled(root, Promise.all(s.items.map((it) => kit.presence(it, true)))); }, { width: 420, interact: TOGGLE, note: 'in from scale .97 and opacity 0 on the person\'s spring' }),
    'only a fade': stage(['variant'], async ({ root }) => { const s = shown(root); await settled(root, Promise.all(s.items.map((it) => kit.presence(it, true, { fade: true })))); }, { width: 420, note: 'its opacity alone, over the dip' }),
    'put away': stage(['empty'], async ({ root }) => {
      const s = shown(root);
      await settled(root, Promise.all(s.items.map((it) => kit.presence(it, true))));
      await settled(root, Promise.all(s.items.map((it) => kit.presence(it, false))));
    }, { width: 420, note: 'hidden only once its exit has ended (R4)' }),
    'turned back mid-way': stage(['variant'], async ({ root }) => {
      const s = shown(root), it = s.items[0] as HTMLElement;
      await settled(root, kit.presence(it, true));
      void kit.presence(it, false);
      await frames(4);
      await settled(root, kit.presence(it, true));
    }, { width: 420, note: 'turned back four frames into its exit: it goes on from where it is, never hidden' }),
    long: stage(['long'], async ({ root }) => { const s = shown(root, 8); await settled(root, Promise.all(s.items.map((it) => kit.presence(it, true)))); }, { width: 420 })
  }),
  cmp('flip', 'Flip', ['primitive:flip'], {
    typical: stage(['typical'], async ({ root }) => { const r = rows(root, NAMES); await settled(root, kit.flip(r.items, toTop(r.box))); }, { width: 320, interact: MOVE, note: 'the last row moved to the top: every row springs from its old box' }),
    'a box that keeps what it holds at its size': stage(['variant'], async ({ root }) => { const f = field(root); await settled(root, kit.flip(f.box, f.narrow, { scale: true, hold: '.lab-hold-part' })); }, { width: 480, interact: [{ name: 'widen it', steps: [{ do: 'click', sel: '[data-lab-narrow]' }], sample: 900 }], note: 'the box springs to its new width; its words and its button go to their places at their own size' }),
    'reversed mid-way': stage(['variant'], async ({ root }) => {
      const r = rows(root, NAMES);
      const there = kit.flip(r.items, toTop(r.box));
      await frames(4);
      await settled(root, Promise.all([there, kit.flip(r.items, () => { r.box.append(r.box.firstElementChild as Node); })]));
    }, { width: 320, note: 'turned back four frames in: it goes on from where it is, with its velocity (L-motion-4)' }),
    long: stage(['long'], async ({ root }) => {
      const r = rows(root, Array.from({ length: 24 }, (_, i) => (NAMES[i % NAMES.length] ?? '') + ' ' + String(i + 1)), true);
      await settled(root, kit.flip(r.items, toTop(r.box)));
    }, { width: 480 })
  }),
  cmp('rearrange', 'Rearrange', ['primitive:rearrange'], {
    typical: stage(['typical'], async ({ root }) => {
      const t = thread(root);
      await settled(root, t.change());
    }, { width: 420, interact: [{ name: 'answer it, then ask again', steps: [{ do: 'click', sel: '[data-lab-answer]' }], sample: 900 }], note: 'the card leaves and its receipt comes in its place: neither is seen where the other still is' }),
    long: stage(['long'], async ({ root }) => { const t = thread(root, 14); await settled(root, t.change()); }, { width: 420 })
  }),
  cmp('layout-scheduler', 'Layout scheduler', ['primitive:frame'], {
    typical: stage(['typical'], async ({ root }) => { await passes(root, 6); }, { width: 360, note: 'reads first, then writes; a read asked for in a write waits for the engine\'s layout, in the same frame' }),
    long: stage(['long'], async ({ root }) => { await passes(root, 40); }, { width: 360 })
  })
];
