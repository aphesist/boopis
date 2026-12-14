/* The bot's computer, a design round for the owner (no board draws it; nothing is built): the ask in a bot's chat, the Computer section
   of its details and the full view. Where it is set up is bots-computer-setup.stories.ts. Kit parts only. */
import { icon, kit } from '@boopis/ui';
import type { ScreenOpts } from '@boopis/ui';
import type { AppCtx, Story } from '../../types';
import { MOCK, node, nodes, open, screen, st, note } from '../../computer-fixtures';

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

/* ───────── 2. the Computer section of the bot's details: awake, asleep; Docker missing and boopis installing it; waking a computer of yours ───────── */
type Place = 'server' | 'awake' | 'idle' | 'asleep' | 'docker' | 'installing' | 'installed' | 'install-failed' | 'off' | 'waking' | 'woken' | 'wake-failed';
const thumb = (o: Partial<ScreenOpts>): string => screen({ fit: 'thumb', ...o });
const tint = (label: string): string => kit.html.button({ label, variant: 'tint', size: 28 });
const ROWS: Record<Place, { label: string; sub: string; control: string; action?: string; after?: string }> = {
  server: { label: 'build-box', sub: 'Its own computer · Always on', control: thumb({}), action: 'opens its computer', after: note('iris keeps working while this computer is off.') },
  awake: { label: 'This computer', sub: 'Awake', control: thumb({}), action: 'opens its computer' },
  idle: { label: 'This computer', sub: 'No screen yet', control: tint('Start it'), after: note('The screen starts when iris first uses it, or when you start it.') },
  asleep: { label: 'Mac mini', sub: 'Asleep', control: thumb({ shows: 'asleep' }), action: 'wakes it' },
  docker: { label: 'This computer', sub: 'Needs Docker', control: tint('Install Docker'), after: note('Bots here work in containers, and containers need Docker. boopis installs it; your system will ask for your password.') },
  installing: { label: 'This computer', sub: 'Installing Docker', control: thumb({ shows: 'connecting' }), after: '<div class="k7-pane__note">' + kit.html.progress({ label: 'Installing Docker', value: { read: 212, total: 540 }, caption: '212 of 540 MB' }) + '</div>' },
  installed: { label: 'This computer', sub: 'Docker is ready · Starting', control: thumb({ shows: 'connecting' }), after: note('Docker is installed. iris\'s container is starting.') },
  'install-failed': { label: 'This computer', sub: 'Couldn\'t install Docker', control: tint('Try again'), after: note('The install stopped before it finished. Try again, or install Docker yourself and check again. Or choose another computer in iris\'s settings.') },
  off: { label: 'Mac mini', sub: 'Off', control: tint('Wake it'), after: note('boopis can wake it over the network.') },
  waking: { label: 'Mac mini', sub: 'Waking…', control: thumb({ shows: 'connecting' }) },
  woken: { label: 'Mac mini', sub: 'Awake', control: thumb({}), action: 'opens its computer' },
  'wake-failed': { label: 'Mac mini', sub: 'Couldn\'t wake it', control: tint('Try again'), after: note('Turn the Mac mini on by hand, then try again.') }
};
function section(place: Place): string {
  const { after, ...row } = ROWS[place];
  return '<h3 class="k7-pane__sec" data-lab-computer>Computer</h3>' + kit.html.card({ variant: 'pane', rows: [row] }) + (after ?? '');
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
  if (v === 'off') return kit.html.button({ label: 'Wake it', variant: 'tint', size: 32 }) + leave;
  if (v !== 'control') return kit.html.segmented({ label: 'Control', items: [{ value: 'watch', label: 'Watching' }, { value: 'take', label: 'Take control' }], value: 'watch' }) + leave;
  return kit.html.notice({ place: 'floating', icon: 'user', title: 'You\'re in control', text: ' · iris is paused and won\'t see what you type', actions: [{ label: 'I\'m done', primary: true, value: 'done' }] }) + leave;
}
const view = (v: View) => async (c: AppCtx): Promise<void> => {
  await open({ left: 'closed' })(c);
  const frame = screen({ fit: 'view', ...(v === 'connecting' ? { shows: 'connecting' } : v === 'off' ? { shows: 'off', note: 'The Mac mini is off. boopis can wake it over the network.' } : {}) });
  c.$('#hx-view-bots').append(node('<div data-lab-computer style="position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); padding: 0 var(--gutter) var(--sp-4); background: inherit;">' +
    '<div style="flex: 1 1 auto; min-height: 0; width: 100%; display: flex; justify-content: center;">' + frame + '</div>' +
    '<div style="display: flex; align-items: center; gap: var(--sp-2); max-width: 100%; min-width: 0;">' + pill(v) + '</div></div>'));
  await c.wait(500);
};

const story: Story = {
  id: 'v7/bots-computer', title: 'The bot\'s computer (design, for the owner)', area: 'bots', kind: 'surface', covers: [], scope: '#hx-app', mock: MOCK,
  states: {
    '1a the ask in the chat': st(['typical', 'owner'], chat('needs'), 'Computer, what to do, the live screen; Take over, I\'m done, Skip'),
    '1b after I\'m done': st(['success'], chat('done'), 'one row, then the bot goes on'),
    '1c after Skip': st(['disabled'], chat('skipped'), 'one row; the bot carries on without it (owner, 11 Dec 2026)'),
    '1d while you are in control': st(['variant'], chat('control'), 'the card stays while the full view is open, and folds once the task is done'),
    '2a details: awake': st(['typical'], details('awake'), 'Computer: this computer, Awake, the live thumbnail; the row opens the full view'),
    '2l details: no screen yet': st(['empty'], details('idle'), 'the container runs but no screen does: Start it starts one, never on its own'),
    '2b details: asleep': st(['variant'], details('asleep'), 'the bot asleep on the thumbnail; the row wakes it'),
    '2c details: Docker missing': st(['empty'], details('docker'), 'boopis installs Docker; the system asks for the password'),
    '2d details: installing Docker': st(['loading'], details('installing'), 'the install\'s progress'),
    '2e details: Docker installed': st(['success'], details('installed'), 'done: the container starts'),
    '2f details: Docker failed': st(['error'], details('install-failed'), 'what to do'),
    '2g details: a computer that is off': st(['variant'], details('off'), 'Wake it, over the network'),
    '2h details: waking': st(['loading'], details('waking'), 'Waking…'),
    '2i details: woken': st(['success'], details('woken'), 'awake'),
    '2j details: couldn\'t wake it': st(['error'], details('wake-failed'), 'turn it on by hand'),
    '2k details: on a server': st(['variant', 'owner'], details('server'), 'a bot on a server you rent: its own computer there, working while this computer is off (owner, 12 Dec 2026)'),
    '3a view: connecting': st(['loading'], view('connecting'), 'the frame replaces the view; the Orbit and Connecting'),
    '3b view: watching': st(['typical'], view('watching'), 'Watching / Take control, and Leave full screen'),
    '3c view: off': st(['error'], view('off'), 'the computer is off: Wake it'),
    '4 view: in control': st(['variant'], view('control'), 'the bot pauses and says so (owner, 11 Dec 2026: option B)')
  }
};
export default story;
