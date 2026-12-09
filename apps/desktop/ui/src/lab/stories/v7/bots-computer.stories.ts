/* The bot's computer, a design round for the owner (no board draws it; nothing is built): the ask in a bot's chat, the Computer section
   of its details, the full view while connecting, watching and in control, and where it is set up. Kit parts only, over the booted app. */
import { icon, kit } from '@boopis/ui';
import type { AppCtx, State, Story } from '../../types';
import { screenFrame } from '../../computer-fixtures';

const IRIS = { id: 'iris', name: 'iris', shape: 'flower', color: '#3b82f6', state: 'idle' } as const;
const MOCK = { url: '/v6/__index.html', note: 'no board draws the bot\'s computer: a derived design for the owner (COVERAGE list 2)' };
const nodes = (html: string): HTMLElement[] => { const t = document.createElement('template'); t.innerHTML = html.trim(); return [...t.content.children].map((e) => kit.wire(e as HTMLElement)); };
const node = (html: string): HTMLElement => nodes(html)[0] as HTMLElement;
const st = (tags: State['tags'], setup: (c: AppCtx) => Promise<void>, note: string, scope?: string): State => ({ tags, note, app: { provider: { sessions: 'none' }, setup }, ...(scope ? { scope } : {}) });
const open = (o: { right?: 'open' | 'closed'; left?: 'open' | 'closed' } = {}) => async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', right: o.right ?? 'closed', ...(o.left ? { left: o.left } : {}) });
  await c.wait(400); c.hx.emit('hx:bot-select', { id: 'iris', from: 'lab' }); await c.wait(700);
};

/* ───────── 1. the ask in the chat: the AskCard's form, the live screen as what it asks about ───────── */
const tile = '<span class="k7-ask__tile">' + icon('terminal', { size: 'm', class: 'k7-ic' }) + '</span>';
const ASK = 'Sign in to the staging site in the browser';
function askCard(state: 'needs' | 'done' | 'skipped' | 'control'): string {
  if (state === 'done') return kit.html.askCard({ variant: 'form', state: 'answered', lead: tile, ask: 'You handed the computer back', word: { text: 'done', tone: 'ok' } });
  if (state === 'skipped') return kit.html.askCard({ variant: 'form', state: 'answered', lead: tile, ask: 'You skipped this step', word: { text: 'skipped' } });
  const control = state === 'control';
  return kit.html.askCard({
    variant: 'form', state: 'needs', lead: tile, who: 'Computer', ...(control ? { word: { text: 'you\'re in control' } } : {}), ask: ASK,
    fields: screenFrame({ kind: 'live' }, { inBlock: true }),
    answers: control ? [{ label: 'Open', value: 'open', primary: true }, { label: 'I\'m done', value: 'done' }]
      : [{ label: 'Take over', value: 'take', primary: true }, { label: 'I\'m done', value: 'done' }, { label: 'Skip', value: 'skip', keys: 'esc', outline: true, end: true }]
  });
}
const turn = (html: string): HTMLElement => node('<div class="bt-turn" data-kind="bot"><div class="bt-turn__body k7-thread">' + html + '</div></div>');
const say = (text: string): string => kit.html.bubble({ kind: 'agent', text });
const slot = (html: string): string => '<div class="bt-cardslot">' + html + '</div>';   /* the room's own spacing round a card (room.ts) */
const chat = (state: 'needs' | 'done' | 'skipped' | 'control') => async (c: AppCtx): Promise<void> => {
  await open()(c);
  const log = c.$('#hx-view-bots .bt-room:not(.bt-group) .bt-log'), held = log.querySelector('.bt-held');
  log.querySelector('.bt-empty')?.remove();   /* iris has no thread in the mock: its first-chat ideas give way to the exchange */
  const after = state === 'done' ? say('Thanks, I\'m in. Checking the plan table at all three widths now.') : state === 'skipped' ? say('Okay, I\'ll check the public pages only and leave the plan table for later.') : '';
  const parts = [node(kit.html.timeSeparator({ text: '14:12' })), turn(say('The plan table only shows when signed in. I opened the staging sign-in page on my computer.') + slot(askCard(state)) + (after ? slot(after) : ''))];
  for (const p of parts) log.insertBefore(p, held);
  log.scrollTop = log.scrollHeight; await c.wait(500);
};

/* ───────── 2. the Computer section of the bot's details ───────── */
type Place = 'awake' | 'asleep' | 'none';
function section(place: Place): string {
  const thumb = (s: Parameters<typeof screenFrame>[0]): string => screenFrame(s, { width: 'calc(var(--ctl) * 2)' });
  const row = place === 'awake' ? { label: 'Container', sub: 'Awake', control: thumb({ kind: 'live' }), action: 'opens its computer' }
    : place === 'asleep' ? { label: 'build-box', sub: 'Asleep', control: thumb({ kind: 'asleep', bot: IRIS, size: 24 }), action: 'wakes its computer' }
      : { label: 'This computer', sub: 'No computer of its own', control: kit.html.button({ label: 'Set up', variant: 'tint', size: 28 }) };
  return '<h3 class="k7-pane__sec" data-lab-computer>Computer</h3>' + kit.html.card({ variant: 'pane', rows: [row] });
}
const details = (place: Place) => async (c: AppCtx): Promise<void> => {
  await open({ right: 'open' })(c);
  const body = c.$('#hx-right-bots .k7-pane__body'), work = [...body.querySelectorAll('.k7-pane__sec')].find((h) => h.textContent === 'Work');
  for (const n of nodes(section(place))) body.insertBefore(n, work ?? null);
  await c.wait(400);
};

/* ───────── 3 and 4. the full view: the frame takes the window, its pill at the foot ───────── */
type View = 'connecting' | 'watching' | 'control' | 'control-paused';
const leave = kit.html.iconButton({ icon: 'restore', label: 'Leave full screen', keys: 'Escape', variant: 'tinted' });
function pill(v: View): string {
  if (v === 'connecting' || v === 'watching') return kit.html.segmented({ label: 'Control', items: [{ value: 'watch', label: 'Watching' }, { value: 'take', label: 'Take control' }], value: 'watch' }) + leave;
  const notice = kit.html.notice({ place: 'floating', icon: 'user', title: 'You\'re in control', text: v === 'control-paused' ? ' · iris is paused and won\'t see what you type' : '', actions: [{ label: 'I\'m done', primary: true, value: 'done' }] });
  return notice + leave;
}
const view = (v: View) => async (c: AppCtx): Promise<void> => {
  await open({ left: 'closed' })(c);
  const host = c.$('#hx-view-bots');
  const frame = v === 'connecting' ? screenFrame({ kind: 'connecting', bot: IRIS }, { fill: true }) : screenFrame({ kind: 'live' }, { fill: true });
  host.append(node('<div data-lab-computer style="position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); padding: 0 var(--gutter) var(--sp-4); background: inherit;">' +
    '<div style="flex: 1 1 auto; min-height: 0; width: 100%; display: grid; place-items: center;">' + frame + '</div>' +
    '<div style="display: flex; align-items: center; gap: var(--sp-2);">' + pill(v) + '</div></div>'));
  await c.wait(500);
};

/* ───────── 5. setting it up: the bot's sheet (A) and Settings' This computer (B) ───────── */
const WHERE = 'A container here';
const placeRows = [
  { label: 'This computer', desc: 'Beside you, on your files', value: 'here' },
  { label: WHERE, desc: 'Its own desktop', value: 'container' },
  { label: 'build-box', desc: 'Your server', value: 'server-build-box' }
];
const sheetSection = (): string => '<div class="k7-section bt-sec" data-lab-computer role="group" aria-label="Computer">' + kit.html.sectionHead({ title: 'Computer', disclosure: true, value: 'container' }) +
  kit.html.field({ id: 'lab-works-on', label: 'Works on', boxed: true, control: kit.html.selectorItem({ variant: 'field', label: 'Works on', value: WHERE, attrs: { 'data-lab-where': '' } }) }) +
  kit.html.field({ id: 'lab-awake', label: 'Awake', inline: true, control: kit.html.switch({ label: 'Awake', checked: true }) }) + '</div>';
const sheet = (menu: boolean) => async (c: AppCtx): Promise<void> => {
  await open()(c); c.hx.emit('hx:bot-settings', { open: true, from: 'lab' }); await c.wait(700);
  const body = c.$('#hx-view-bots .k7-pane__body'), look = body.querySelector('[data-name="look"]');
  body.insertBefore(node(sheetSection()), look?.nextElementSibling ?? null);
  (document.activeElement as HTMLElement | null)?.blur(); await c.wait(400);
  if (!menu) return;
  kit.openMenu(c.$('[data-lab-where]'), { label: 'Works on', variant: 'list', place: 'below', align: 'start',
    entries: [...placeRows.map((r) => ({ ...r, role: 'menuitemradio', checked: r.label === WHERE })), '-', { label: 'Add a server', icon: 'plus', value: 'add' }] });
  await c.wait(400);
};
/* board O-X02 draws General's "This computer" with "Where bots work · Container · Change": the place new bots get; each computer below is derived */
const thisComputer = (): string => '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'This computer' }) + kit.html.card({ rows: [
  { label: 'Where bots work', sub: 'Container', control: kit.html.button({ label: 'Change', variant: 'tint', size: 28 }) }] }) + '</div>' +
  '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'Computers', count: '2' }) + kit.html.card({ rows: [
  { label: WHERE, sub: 'iris, moss · Awake', control: kit.html.switch({ label: 'Awake', checked: true }) },
  { label: 'build-box', sub: 'kai · Asleep', control: kit.html.switch({ label: 'Awake', checked: false }) }] }) + '</div>';
const general = async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', left: 'rail', right: 'closed' }); await c.wait(300);
  c.hx.emit('hx:open-settings', { section: 'general', from: 'lab' }); await c.wait(800);
  const page = c.$('#hx-settings .k7-dialog__page'), body = page.querySelector('.k7-page__body') ?? page;
  for (const n of nodes(thisComputer())) body.append(n);
  (document.activeElement as HTMLElement | null)?.blur(); await c.wait(200); page.scrollTop = page.scrollHeight; await c.wait(300);
};

const story: Story = {
  id: 'v7/bots-computer', title: 'The bot\'s computer (design, for the owner)', area: 'bots', kind: 'surface', covers: [], scope: '#hx-app', mock: MOCK,
  states: {
    '1a the ask in the chat': st(['typical', 'owner'], chat('needs'), 'Computer, what to do, the live screen; Take over, I\'m done, Skip'),
    '1b after I\'m done': st(['success'], chat('done'), 'one row, then the bot goes on'),
    '1c after Skip': st(['disabled'], chat('skipped'), 'one row; the bot goes on without it (owner question 2)'),
    '1d while you are in control': st(['variant'], chat('control'), 'the card while the full view is open'),
    '2a details: awake': st(['typical'], details('awake'), 'Computer: the place, Awake, the live thumbnail; the row opens the full view'),
    '2b details: asleep': st(['variant'], details('asleep'), 'the bot asleep on the thumbnail; the row wakes it'),
    '2c details: none yet': st(['empty'], details('none'), 'works on this computer: Set up opens the sheet at Computer'),
    '3a view: connecting': st(['loading'], view('connecting'), 'the frame replaces the view; the bot\'s working orb and Connecting'),
    '3b view: watching': st(['typical'], view('watching'), 'Watching / Take control, and Leave full screen'),
    '4a view: in control (A)': st(['variant'], view('control'), 'You\'re in control, I\'m done (owner question 3, option A)'),
    '4b view: in control (B)': st(['variant'], view('control-paused'), 'the pill also says the bot is paused and blind to typing (option B)'),
    '5a setup: the bot\'s sheet': st(['typical'], sheet(false), 'a Computer section under Look: where it works, and Awake (owner question 1, A)'),
    '5b setup: choosing the place': st(['open'], sheet(true), 'the kit\'s Menu: this computer, a container, a server; Add a server'),
    '5c setup: Settings, General': st(['variant'], general, 'General\'s This computer as board O-X02 draws it, and each computer with its Awake (owner question 1, B)')
  }
};
export default story;
