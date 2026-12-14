/* A bot's live screen, watch only, in the pane (stories v7/bots-computer 2a, 3a, 3b), for a bot that works in a container here; the
   thumb and the card show the last picture, the full view the screen itself. Elsewhere nothing is drawn. */
import { kit } from '@boopis/ui';
import { frag } from '../../core/dom';
import { data } from '../../data';
import type { Bot, ScreenSession, ScreenShows } from '../../data';

const WORDS: Record<ScreenShows, string> = { live: 'Awake', connecting: 'Starting', asleep: 'Asleep', off: 'Off' };
const EVERY = 2000;

interface Held { session: ScreenSession; shows: ScreenShows; picture: string | null; off: () => void; timer: ReturnType<typeof setInterval> }
const held = new Map<string, Held>();
const container = new Map<string, boolean>();   /* whether a bot works in a container, as the host last said */
let repaint: (() => void) | null = null;
let checked: (() => void) | null = null;
let current: string | null = null;

const label = (b: { name: string }): string => b.name + '’s computer';
const tell = (): void => { repaint?.(); };

function ask(id: string): void {
  void data().places?.botState(id).then((s) => { if (container.get(id) !== (s.place === 'container')) { container.set(id, s.place === 'container'); tell(); } }, () => undefined);
}
function hold(b: Bot): void {
  const src = data().screen;
  if (!src || held.has(b.id)) return;
  const session = src.open(b.id);
  const h: Held = { session, shows: session.shows.get(), picture: null, off: () => undefined, timer: setInterval(() => {
    if (document.visibilityState !== 'visible' || h.shows !== 'live') return;
    const next = session.snapshot();
    if (next !== h.picture) { h.picture = next; tell(); }
  }, EVERY) };
  h.off = session.shows.subscribe((s) => { h.shows = s; if (s !== 'live') h.picture = null; tell(); });
  held.set(b.id, h);
}
function letGo(id: string): void {
  const h = held.get(id);
  if (!h) return;
  clearInterval(h.timer);
  h.off();
  h.session.release();
  held.delete(id);
}

/** the bot whose pane is open, or none: its screen is watched while it is, and `again` draws the pane when something changed */
export function trackScreen(b: Bot | null, again: () => void): void {
  repaint = again;
  current = b?.id ?? null;
  for (const id of [...held.keys()]) if (id !== b?.id) letGo(id);
  if (!b) container.clear();   /* asked again when a pane opens: where a bot works may have changed meanwhile */
  if (!b || !data().screen || !data().places) return;
  if (!checked) { checked = data().places?.list.subscribe(() => { container.clear(); if (current) ask(current); }) ?? null; }
  if (!container.has(b.id)) { container.set(b.id, false); ask(b.id); }
  if (container.get(b.id)) hold(b);
  else letGo(b.id);
}

/** the bot's screen as the kit's Screen, from what is held: the last picture while live, the Orbit, the bot asleep or the mark */
export function frameHTML(b: Bot, fit: 'card' | 'thumb' | 'view'): string {
  const h = held.get(b.id);
  const shows: ScreenShows = h?.shows ?? 'connecting';
  const live = shows === 'live' && h?.picture;
  return kit.html.screen({ shows: live ? 'live' : shows === 'live' ? 'connecting' : shows, ...(live ? { src: h.picture as string } : {}), label: label(b), fit, bot: b });
}

/** the Computer section of the pane (story 2a): one row, its thumb, pressing it opens the full view; '' for a bot with no screen here */
export function computerRows(b: Bot): string {
  if (!held.has(b.id)) return '';
  const h = held.get(b.id) as Held;
  return '<h3 class="k7-pane__sec" data-screen-section>Computer</h3>' + kit.html.card({ variant: 'pane', rows: [{ label: 'This computer', sub: WORDS[h.shows], control: frameHTML(b, 'thumb'), action: 'opens its computer', attrs: { 'data-screen': b.id } }] });
}

/** the full view (stories 3a, 3b): the frame takes the room with a way out at its foot. Escape or the button leave it. */
export function openScreenView(b: Bot, over: HTMLElement): () => void {
  const src = data().screen;
  if (!src) return () => undefined;
  const session = src.open(b.id);
  const layer = document.createElement('div');
  layer.className = 'bt-screenview';
  layer.tabIndex = -1;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-label', label(b));
  layer.dataset['screenView'] = b.id;
  const stage = document.createElement('div');
  stage.className = 'bt-screenview__stage';
  const pill = document.createElement('div');
  pill.className = 'bt-screenview__pill';
  pill.append(frag(kit.html.iconButton({ icon: 'restore', label: 'Leave full screen', keys: 'Escape', variant: 'tinted' })));
  layer.append(stage, pill);
  const draw = (shows: ScreenShows): void => {
    session.unmount();
    const frame = frag(kit.html.screen({ shows: shows === 'live' ? 'connecting' : shows, label: label(b), fit: 'view', bot: b }));
    stage.replaceChildren(frame);
    kit.wire(stage);
    if (shows !== 'live') return;
    frame.dataset['shows'] = 'live';
    frame.querySelector('.k7-screen__face')?.remove();
    session.mount(frame);
  };
  const off = session.shows.subscribe(draw);
  draw(session.shows.get());
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    off();
    session.release();
    layer.remove();
  };
  layer.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  pill.addEventListener('click', close);
  over.append(layer);
  layer.focus();
  return close;
}
