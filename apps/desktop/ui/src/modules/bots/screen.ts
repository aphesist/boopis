/* A bot's live screen in the pane (stories v7/bots-computer 2a, 3a, 3b, 4), for a bot that works in a container here; the thumb and
   the card show the last picture, the full view the screen itself, which the person may take control of there. Elsewhere nothing is drawn. */
import { kit } from '@boopis/ui';
import { frag } from '../../core/dom';
import { data } from '../../data';
import type { Bot, ScreenSession, ScreenShows } from '../../data';

const WORDS: Record<ScreenShows, string> = { live: 'Awake', connecting: 'Starting', idle: 'No screen yet', asleep: 'Asleep', off: 'Off' };
/** the kit's Screen has four faces: a screen not started yet is drawn as off, and says so */
export const face = (s: ScreenShows): { shows: 'live' | 'connecting' | 'asleep' | 'off'; note?: string } => (s === 'idle' ? { shows: 'off', note: 'No screen yet' } : { shows: s });
const EVERY = 2000;

interface Held { session: ScreenSession; shows: ScreenShows; starting: boolean; picture: string | null; off: () => void; timer: ReturnType<typeof setInterval> }
const held = new Map<string, Held>();
const container = new Map<string, boolean>();   /* whether a bot works in a container, as the host last said */
let repaint: (() => void) | null = null;
let checked: (() => void) | null = null;
let current: string | null = null;

export const label = (b: { name: string }): string => b.name + '’s computer';
const tell = (): void => { repaint?.(); };

function ask(id: string): void {
  void data().places?.botState(id).then((s) => { if (container.get(id) !== (s.place === 'container')) { container.set(id, s.place === 'container'); tell(); } }, () => undefined);
}
function hold(b: Bot): void {
  const src = data().screen;
  if (!src || held.has(b.id)) return;
  const session = src.open(b.id);
  const h: Held = { session, shows: session.shows.get(), starting: false, picture: null, off: () => undefined, timer: setInterval(() => {
    if (document.visibilityState !== 'visible' || h.shows !== 'live') return;
    const next = session.snapshot();
    if (next !== h.picture) { h.picture = next; tell(); }
  }, EVERY) };
  h.off = session.shows.subscribe((s) => { h.shows = s; if (s !== 'idle') h.starting = false; if (s !== 'live') h.picture = null; tell(); });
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
  const look = live ? { shows: 'live' as const } : shows === 'live' ? { shows: 'connecting' as const } : h?.starting ? { shows: 'connecting' as const } : face(shows);
  return kit.html.screen({ ...look, ...(live ? { src: h.picture as string } : {}), label: label(b), fit, bot: b });
}

/** the Computer section of the pane (story 2a): one row, its thumb, pressing it opens the full view; '' for a bot with no screen here */
export function computerRows(b: Bot): string {
  if (!held.has(b.id)) return '';
  const h = held.get(b.id) as Held;
  const idle = h.shows === 'idle' && !h.starting;
  const row = idle ? { label: 'This computer', sub: WORDS.idle, control: kit.html.button({ label: 'Start it', variant: 'tint', size: 28, attrs: { 'data-screen-start': b.id } }) }
    : { label: 'This computer', sub: h.starting ? WORDS.connecting : WORDS[h.shows], control: frameHTML(b, 'thumb'), action: 'opens its computer', attrs: { 'data-screen': b.id } };
  return '<h3 class="k7-pane__sec" data-screen-section>Computer</h3>' + kit.html.card({ variant: 'pane', rows: [row] });
}

/** the person pressed "Start it": the screen is asked to start now, never before; it reads as starting until the host says more */
export function startScreen(b: Bot): void {
  const h = held.get(b.id);
  if (h) { h.starting = true; tell(); }
  void data().screen?.start(b.id).catch((e: unknown) => {
    if (h) { h.starting = false; tell(); }
    kit.notify(e instanceof Error && e.message ? e.message : 'The screen could not be started');
  });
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
  const leave = frag(kit.html.iconButton({ icon: 'restore', label: 'Leave full screen', keys: 'Escape', variant: 'tinted' }));
  pill.append(leave);
  const start = frag(kit.html.button({ label: 'Start it', variant: 'tint', size: 32, attrs: { 'data-screen-start': b.id } }));
  start.hidden = true;
  pill.prepend(start);
  start.addEventListener('click', () => { startScreen(b); });
  /* watching: the choice to take control (3b); in control: the notice and "I'm done" (4). Only the host's word makes it so */
  const bar = document.createElement('div');
  bar.className = 'bt-screenview__control';
  pill.prepend(bar);
  const drawBar = (): void => {
    const have = session.control.get();
    const next = have ? kit.html.notice({ place: 'floating', icon: 'user', title: 'You\'re in control', text: ' · ' + b.name + ' is paused and won\'t see what you type', actions: [{ label: 'I\'m done', primary: true, value: 'done' }] })
      : session.shows.get() === 'live' ? kit.html.segmented({ label: 'Control', items: [{ value: 'watch', label: 'Watching' }, { value: 'take', label: 'Take control' }], value: 'watch' }) : '';
    bar.replaceChildren(...(next ? [frag(next)] : []));
    kit.wire(bar);
  };
  const said = (e: unknown): void => { kit.notify(e instanceof Error && e.message ? e.message : 'The screen could not be taken'); };
  bar.addEventListener('ui:change', (e) => {
    if ((e as CustomEvent<{ value: string }>).detail.value !== 'take') return;
    e.preventDefault();
    session.takeOver().catch(said);
  });
  bar.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-value="done"]')) session.handBack().catch(said); });
  layer.append(stage, pill);
  const draw = (shows: ScreenShows): void => {
    session.unmount();
    start.hidden = shows !== 'idle';
    drawBar();
    const frame = frag(kit.html.screen({ ...(shows === 'live' ? { shows: 'connecting' as const } : face(shows)), label: label(b), fit: 'view', bot: b }));
    stage.replaceChildren(frame);
    kit.wire(stage);
    if (shows !== 'live') return;
    frame.dataset['shows'] = 'live';
    frame.querySelector('.k7-screen__face')?.remove();
    session.mount(frame);
  };
  const off = session.shows.subscribe(draw);
  const offControl = session.control.subscribe(drawBar);
  draw(session.shows.get());
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    off();
    offControl();
    session.release();
    layer.remove();
  };
  /* Escape is the bot's screen's own key while the person has it; "I'm done" comes first */
  layer.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !session.control.get()) { e.preventDefault(); close(); } });
  leave.addEventListener('click', close);
  over.append(layer);
  layer.focus();
  return close;
}
