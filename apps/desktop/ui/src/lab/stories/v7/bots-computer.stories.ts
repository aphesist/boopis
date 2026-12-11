/* The bot's computer, a design round for the owner (no board draws it; nothing is built): the ask in a bot's chat, the Computer section
   of its details, the full view, the default in Settings with a bot's own choice, and adding a server or a computer. Kit parts only. */
import { icon, kit } from '@boopis/ui';
import type { ScreenOpts } from '@boopis/ui';
import type { AppCtx, State, Story } from '../../types';
import { DESKTOP } from '../../computer-fixtures';

const IRIS = { id: 'iris', name: 'iris', shape: 'flower', color: '#3b82f6', state: 'idle' } as const;
const MOCK = { url: '/v6/__index.html', note: 'no board draws the bot\'s computer: a derived design for the owner (COVERAGE list 2)' };
const nodes = (html: string): HTMLElement[] => { const t = document.createElement('template'); t.innerHTML = html.trim(); return [...t.content.children].map((e) => kit.wire(e as HTMLElement)); };
const node = (html: string): HTMLElement => nodes(html)[0] as HTMLElement;
const st = (tags: State['tags'], setup: (c: AppCtx) => Promise<void>, note: string): State => ({ tags, note, app: { provider: { sessions: 'none' }, setup } });
const open = (o: { right?: 'open' | 'closed'; left?: 'open' | 'closed' } = {}) => async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', right: o.right ?? 'closed', ...(o.left ? { left: o.left } : {}) });
  await c.wait(400); c.hx.emit('hx:bot-select', { id: 'iris', from: 'lab' }); await c.wait(700);
};
const blur = (): void => { (document.activeElement as HTMLElement | null)?.blur(); };
const screen = (o: Partial<ScreenOpts>): string => kit.html.screen({ shows: 'live', src: DESKTOP, label: 'iris\'s computer', bot: IRIS, ...o });
const note = (text: string): string => '<p class="k7-pane__note">' + text + '</p>';

/* ───────── 1. the ask in the chat: the AskCard's form, the live screen as what it asks about ───────── */
const tile = '<span class="k7-ask__tile">' + icon('computer', { size: 'm', class: 'k7-ic' }) + '</span>';
type Ask = 'needs' | 'done' | 'skipped' | 'control';
function askCard(state: Ask): string {
  if (state === 'done') return kit.html.askCard({ variant: 'form', state: 'answered', lead: tile, ask: 'You handed the computer back', word: { text: 'done', tone: 'ok' } });
  if (state === 'skipped') return kit.html.askCard({ variant: 'form', state: 'answered', lead: tile, ask: 'You skipped this step', word: { text: 'skipped' } });
  const control = state === 'control';
  return kit.html.askCard({
    variant: 'form', state: 'needs', lead: tile, who: 'Computer', ...(control ? { word: { text: 'you\'re in control' } } : {}), ask: 'Sign in to the staging site in the browser',
    fields: screen({}),
    answers: control ? [{ label: 'Open', value: 'open', primary: true }, { label: 'I\'m done', value: 'done' }]
      : [{ label: 'Take over', value: 'take', primary: true }, { label: 'I\'m done', value: 'done' }, { label: 'Skip', value: 'skip', keys: 'esc', outline: true, end: true }]
  });
}
const turn = (html: string): HTMLElement => node('<div class="bt-turn" data-kind="bot"><div class="bt-turn__body k7-thread">' + html + '</div></div>');
const say = (text: string): string => kit.html.bubble({ kind: 'agent', text });
const slot = (html: string): string => '<div class="bt-cardslot">' + html + '</div>';   /* the room's own spacing round a card (room.ts) */
const chat = (state: Ask) => async (c: AppCtx): Promise<void> => {
  await open()(c);
  const log = c.$('#hx-view-bots .bt-room:not(.bt-group) .bt-log'), held = log.querySelector('.bt-held');
  log.querySelector('.bt-empty')?.remove();   /* iris has no thread in the mock: its first-chat ideas give way to the exchange */
  const after = state === 'done' ? say('Thanks, I\'m in. Checking the plan table at all three widths now.') : state === 'skipped' ? say('Okay, I\'ll check the public pages only and leave the plan table for later.') : '';
  const parts = [node(kit.html.timeSeparator({ text: '14:12' })), turn(say('The plan table only shows when signed in. I opened the staging sign-in page on my computer.') + slot(askCard(state)) + (after ? slot(after) : ''))];
  for (const p of parts) log.insertBefore(p, held);
  log.scrollTop = log.scrollHeight; await c.wait(500);
};

/* ───────── 2. the Computer section of the bot's details ───────── */
type Place = 'awake' | 'asleep' | 'off' | 'none';
const thumb = (o: Partial<ScreenOpts>): string => screen({ fit: 'thumb', ...o });
function section(place: Place): string {
  const row = place === 'awake' ? { label: 'This computer', sub: 'Awake', control: thumb({}), action: 'opens its computer' }
    : place === 'asleep' ? { label: 'Mac mini', sub: 'Asleep', control: thumb({ shows: 'asleep' }), action: 'wakes it' }
      : place === 'off' ? { label: 'Mac mini', sub: 'Off or out of reach', control: thumb({ shows: 'off' }), action: 'tries again' }
        : { label: 'This computer', sub: 'Needs Docker or Podman', control: kit.html.button({ label: 'Check again', variant: 'tint', size: 28 }) };
  const after = place === 'none' ? note('Bots work in containers here, and containers need Docker or Podman. Install one, then check again. Or choose another computer in iris\'s settings.')
    : place === 'off' ? note('The Mac mini has to be on for iris to work there.') : '';
  return '<h3 class="k7-pane__sec" data-lab-computer>Computer</h3>' + kit.html.card({ variant: 'pane', rows: [row] }) + after;
}
const details = (place: Place) => async (c: AppCtx): Promise<void> => {
  await open({ right: 'open' })(c);
  const body = c.$('#hx-right-bots .k7-pane__body'), work = [...body.querySelectorAll('.k7-pane__sec')].find((h) => h.textContent === 'Work');
  for (const n of nodes(section(place))) body.insertBefore(n, work ?? null);
  await c.wait(400);
};

/* ───────── 3 and 4. the full view: the frame takes the window, its pill at the foot ───────── */
type View = 'connecting' | 'watching' | 'off' | 'control';
const leave = kit.html.iconButton({ icon: 'restore', label: 'Leave full screen', keys: 'Escape', variant: 'tinted' });
function pill(v: View): string {
  if (v === 'off') return kit.html.button({ label: 'Try again', variant: 'tint', size: 32 }) + leave;
  if (v !== 'control') return kit.html.segmented({ label: 'Control', items: [{ value: 'watch', label: 'Watching' }, { value: 'take', label: 'Take control' }], value: 'watch' }) + leave;
  return kit.html.notice({ place: 'floating', icon: 'user', title: 'You\'re in control', text: ' · iris is paused and won\'t see what you type', actions: [{ label: 'I\'m done', primary: true, value: 'done' }] }) + leave;
}
const view = (v: View) => async (c: AppCtx): Promise<void> => {
  await open({ left: 'closed' })(c);
  const frame = screen({ fit: 'view', ...(v === 'connecting' ? { shows: 'connecting' } : v === 'off' ? { shows: 'off', note: 'Can\'t reach the Mac mini. It has to be on.' } : {}) });
  c.$('#hx-view-bots').append(node('<div data-lab-computer style="position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); padding: 0 var(--gutter) var(--sp-4); background: inherit;">' +
    '<div style="flex: 1 1 auto; min-height: 0; width: 100%; display: flex; justify-content: center;">' + frame + '</div>' +
    '<div style="display: flex; align-items: center; gap: var(--sp-2);">' + pill(v) + '</div></div>'));
  await c.wait(500);
};

/* ───────── 5. the default for every bot (Settings, General) and one bot's own choice (its sheet) ───────── */
const PLACES = [
  { label: 'This computer', desc: 'A container for each bot', value: 'here' },
  { label: 'Mac mini', desc: 'Yours, when it\'s on', value: 'mac-mini' },
  { label: 'build-box', desc: 'A server you rent', value: 'server-build-box' }
];
const ADD = [{ label: 'Add a server', icon: 'plus', value: 'add-server' }, { label: 'Add a computer of yours', icon: 'plus', value: 'add-computer' }];
/* board O-X02 draws General's "This computer" with "Where bots work · Container · Change": the default every bot uses */
const general = (): string => '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'This computer' }) + kit.html.card({ rows: [
  { label: 'Where bots work', sub: 'This computer, a container for each bot', control: kit.html.button({ label: 'Change', variant: 'tint', size: 28, attrs: { 'data-lab-default': '' } }) }] }) + '</div>' +
  '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'Computers', count: '3' }) + kit.html.card({ rows: [
  { label: 'This computer', sub: 'iris, moss · Awake', control: kit.html.switch({ label: 'Awake', checked: true }) },
  { label: 'Mac mini', sub: 'kai · Asleep', control: kit.html.switch({ label: 'Awake', checked: false }) },
  { label: 'build-box', sub: 'nina · Awake', control: kit.html.switch({ label: 'Awake', checked: true }) }] }) +
  '<div style="margin-top: var(--sp-3);">' + kit.html.actions({ buttonsHTML: ADD.map((a) => kit.html.button({ label: a.label, variant: 'tint', size: 28 })).join('') }) + '</div></div>';
const settings = (menu: boolean) => async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', left: 'rail', right: 'closed' }); await c.wait(300);
  c.hx.emit('hx:open-settings', { section: 'general', from: 'lab' }); await c.wait(800);
  const page = c.$('#hx-settings .k7-dialog__page'), body = page.querySelector('.k7-page__body') ?? page;
  for (const n of nodes(general())) body.append(n);
  blur(); await c.wait(200); page.scrollTop = page.scrollHeight; await c.wait(300);
  if (!menu) return;
  kit.openMenu(c.$('[data-lab-default]'), { label: 'Where bots work', variant: 'list', place: 'below', align: 'end', entries: PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: r.value === 'here' })) });
  await c.wait(400);
};
type Pick = 'default' | 'menu' | 'own';
const sheetSection = (p: Pick): string => '<div class="k7-section bt-sec" data-lab-computer role="group" aria-label="Computer">' + kit.html.sectionHead({ title: 'Computer', disclosure: true, value: p === 'own' ? 'Mac mini' : 'default' }) +
  kit.html.field({ id: 'lab-works-on', label: 'Works on', boxed: true, hint: p === 'own' ? 'Only iris. The default is this computer.' : 'This computer, its own container', control: kit.html.selectorItem({ variant: 'field', label: 'Works on', value: p === 'own' ? 'Mac mini' : 'Uses the default', attrs: { 'data-lab-where': '' } }) }) + '</div>';
const sheet = (p: Pick) => async (c: AppCtx): Promise<void> => {
  await open()(c); c.hx.emit('hx:bot-settings', { open: true, from: 'lab' }); await c.wait(700);
  const body = c.$('#hx-view-bots .k7-pane__body'), look = body.querySelector('[data-name="look"]');
  body.insertBefore(node(sheetSection(p)), look?.nextElementSibling ?? null);
  blur(); await c.wait(p === 'menu' ? 1200 : 400);   /* the sheet settles first: a menu opened while it slides in closes again */
  if (p !== 'menu') return;
  kit.openMenu(c.$('[data-lab-where]'), { label: 'Works on', variant: 'list', place: 'below', align: 'start',
    entries: [{ label: 'Uses the default', desc: 'This computer', value: 'default', role: 'menuitemradio', checked: true }, '-', ...PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: false })), '-', ...ADD] });
  await c.wait(400);
};

/* ───────── 6 and 7. adding a server, or a computer of yours: the host reaches both over SSH (ADR-0067), so one form ───────── */
type Add = 'form' | 'trust' | 'unreachable' | 'refused' | 'computer';
const PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK7mQ2vTn4Lw8pXe3sYbR1cJ9dHfU6aZo0gV5kNqE2xW boopis';
const FINGERPRINT = 'SHA256:p4Vt9wq2LxN7cRj3mZ8sKdY1eHb6uGfA0oTiQ5nWvXk';
function addForm(a: Add): string {
  const mine = a === 'computer';
  const f = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string => kit.html.field({ id: 'lab-add-' + id, label, value, ...more });
  const keyPart = a === 'trust'
    ? '<p class="k7-pane__note">The server answered with this key. If your host shows the same one, trust it.</p>' + kit.html.well({ kind: 'code', text: FINGERPRINT, label: 'The server\'s key', attrs: { 'data-wrap': '' } })
    : kit.html.field({ id: 'lab-add-key', label: 'Key', control: kit.html.segmented({ label: 'Key', items: [{ value: 'make', label: 'Make one' }, { value: 'file', label: 'Use a key file' }], value: 'make' }) }) +
      kit.html.field({ id: 'lab-add-pub', ariaLabel: 'The new key, to copy', hint: 'Put this key on the server for that user, then test.', control: kit.html.well({ kind: 'code', text: PUBLIC, label: 'The new key, to copy', attrs: { 'data-wrap': '' } }),
        ...(a === 'refused' ? { error: 'The server refused the key. Put it on the server for deploy, then test again.' } : {}) });
  return kit.html.dialog({
    title: mine ? 'Add a computer of yours' : 'Add a server', id: 'lab-add', scrim: false,
    body: note(mine ? 'A Mac mini, an old laptop: any computer you own. It has to be on while bots work there.' : 'A server you rent. Bots reach it with a key, never a password.') +
      f('name', 'Name', mine ? 'Mac mini' : 'build-box') + f('host', 'Address', mine ? 'mac-mini.local' : '203.0.113.24', a === 'unreachable' ? { error: 'The server did not answer. Check the address and the port.' } : {}) +
      '<div style="display: flex; gap: var(--sp-3);"><div style="flex: 0 0 calc(var(--ctl) * 3);">' + f('port', 'Port', '22') + '</div><div style="flex: 1 1 auto; min-width: 0;">' + f('user', 'User', mine ? 'admin' : 'deploy') + '</div></div>' +
      keyPart,
    actions: a === 'trust' ? [{ label: 'Cancel', variant: 'ghost' }, { label: 'Trust and add', variant: 'primary' }] : [{ label: a === 'form' || mine ? 'Test' : 'Test again' }, { label: 'Add', variant: 'primary', disabled: true, tip: 'Test it first' }]
  });
}
const adding = (a: Add) => async (c: AppCtx): Promise<void> => {
  await open()(c);
  const d = document.createElement('dialog'); d.className = 'hx-dialog'; d.setAttribute('aria-label', 'Add a computer');   /* the shell's own modal host, as Settings */
  d.append(node(addForm(a))); c.$('#hx-app').append(d); d.showModal();
  blur(); await c.wait(500);
};

const story: Story = {
  id: 'v7/bots-computer', title: 'The bot\'s computer (design, for the owner)', area: 'bots', kind: 'surface', covers: [], scope: '#hx-app', mock: MOCK,
  states: {
    '1a the ask in the chat': st(['typical', 'owner'], chat('needs'), 'Computer, what to do, the live screen; Take over, I\'m done, Skip'),
    '1b after I\'m done': st(['success'], chat('done'), 'one row, then the bot goes on'),
    '1c after Skip': st(['disabled'], chat('skipped'), 'one row; the bot carries on without it (owner, 11 Dec 2026)'),
    '1d while you are in control': st(['variant'], chat('control'), 'the card stays while the full view is open, and folds once the task is done'),
    '2a details: awake': st(['typical'], details('awake'), 'Computer: this computer, Awake, the live thumbnail; the row opens the full view'),
    '2b details: asleep': st(['variant'], details('asleep'), 'the bot asleep on the thumbnail; the row wakes it'),
    '2c details: no Docker or Podman': st(['empty'], details('none'), 'containers cannot start here: what to do, and Check again'),
    '2d details: off or out of reach': st(['error'], details('off'), 'a computer of yours that is off: it has to be on'),
    '3a view: connecting': st(['loading'], view('connecting'), 'the frame replaces the view; the Orbit and Connecting'),
    '3b view: watching': st(['typical'], view('watching'), 'Watching / Take control, and Leave full screen'),
    '3c view: off or out of reach': st(['error'], view('off'), 'the frame says it cannot reach the computer; Try again'),
    '4 view: in control': st(['variant'], view('control'), 'the bot pauses and says so (owner, 11 Dec 2026: option B)'),
    '5a default: Settings, General': st(['typical'], settings(false), 'where every bot works, and each computer with its Awake'),
    '5b default: choosing': st(['open'], settings(true), 'this computer, a computer of yours, a server you rent'),
    '5c bot: uses the default': st(['typical'], sheet('default'), 'the bot\'s sheet until its computer is changed'),
    '5d bot: choosing': st(['open'], sheet('menu'), 'the default, a computer of its own, or add one'),
    '5e bot: its own computer': st(['variant'], sheet('own'), 'an override: only this bot works there'),
    '6a add a server': st(['typical'], adding('form'), 'name, address, port, user, and a key boopis makes'),
    '6b add a server: check its key': st(['success'], adding('trust'), 'after Test: the server\'s key to confirm'),
    '6c add a server: can\'t reach it': st(['error'], adding('unreachable'), 'the server did not answer'),
    '6d add a server: key refused': st(['error'], adding('refused'), 'the server refused the key'),
    '7 add a computer of yours': st(['variant'], adding('computer'), 'the same form; it has to be on, said once')
  }
};
export default story;
