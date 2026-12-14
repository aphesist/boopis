/* Where the bot's computer is set up, a design round for the owner (no board draws it but O-B06; nothing is built): Settings, General,
   a bot's own choice, Docker, adding a server you rent, pairing a computer of yours, and the onboarding's three places. Kit parts only. */
import { kit } from '@boopis/ui';
import { frames } from '../../story';
import type { AppCtx, State, Story } from '../../types';
import { blur, menuAt, MOCK, node, nodes, open, showDialog, st } from '../../computer-fixtures';
import firstRun from './first-run-app.stories';
import { serverDialog } from '../../../modules/settings/computer-setup';
import { pairDialog, type PairValues } from '../../../modules/settings/computer-pair';
import { awakeRow } from '../../../modules/settings/computer-awake';
import { moveDialog } from '../../../modules/settings/computer-move';
import type { Place } from '../../../data/places';
import { KIND_LIST, kindTiles, laterRow, otherCard, type Kind } from '../../../modules/onboarding/place';

const tint = (label: string, attrs?: Record<string, string>): string => kit.html.button({ label, variant: 'tint', size: 28, ...(attrs ? { attrs } : {}) });

/* ───────── 5. Settings, General: the default, Docker, the way in for other computers, the three kinds of place, the computers ───────── */
type Docker = 'ready' | 'missing' | 'installing' | 'failed';
const DOCKER: Record<Docker, { sub: string; control?: string; after?: string }> = {
  ready: { sub: 'Docker is ready' },
  missing: { sub: 'Docker isn\'t installed. boopis installs it; your system will ask for your password.', control: tint('Install Docker') },
  installing: { sub: 'Installing Docker', after: kit.html.progress({ label: 'Installing Docker', value: { read: 212, total: 540 }, caption: '212 of 540 MB' }) },
  failed: { sub: 'Couldn\'t install Docker. Try again, or install it yourself and check again.', control: tint('Try again') }
};
const PLACES = [
  { label: 'This computer', desc: 'A container for each bot', value: 'here' },
  { label: 'Mac mini', desc: 'Yours, when it\'s on', value: 'mac-mini' },
  { label: 'build-box', desc: 'Always on', value: 'server-build-box' }
];
/* the three kinds, equal (owner, 11 Dec 2026): the Tiles' Settings form, as Models' "Add another" draws its labs; the list is the first run's own */
const KINDS = kit.html.tiles({ variant: 'labs', label: 'Places bots can work', tiles: KIND_LIST.map((t) => ({ ...t })) });
/** the Mac mini as the host lists it: just paired and awake (7e), or asleep and wakeable from here */
const MINI = (fresh: boolean): Place => ({ id: 'server-mac-mini', kind: 'server', label: 'Mac mini', hint: 'kai@10.0.0.9', state: 'ok', reason: null, bots: [], user: 'kai', yours: true,
  awake: fresh, canWake: true, power: fresh ? 'awake' : 'asleep', ...(fresh ? { pairedAt: new Date().toISOString() } : {}) });
function general(o: { docker?: Docker; lend?: boolean; paired?: boolean } = {}): string {
  const d = DOCKER[o.docker ?? 'ready'];
  const head = '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'This computer' }) + kit.html.card({ rows: [
    { label: 'Where bots work', sub: 'This computer, a container for each bot', control: tint('Change', { 'data-lab-default': '' }) },
    { label: 'Containers', sub: d.sub, wrap: true, ...(d.control ? { control: d.control } : {}) },
    { label: 'Other computers can send bots here', sub: 'boopis turns on SSH, and waking over the network if this computer can', wrap: true, control: kit.html.switch({ label: 'Other computers can send bots here', checked: !!o.lend }) }] }) +
    (d.after ? '<div class="k7-pane__note">' + d.after + '</div>' : '') + '</div>';
  const kinds = '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'Places bots can work' }) + KINDS + '</div>';
  const list = '<div class="k7-section" data-lab-computer>' + kit.html.sectionHead({ title: 'Computers', count: '3' }) + kit.html.card({ rows: [
    { label: 'This computer', sub: 'iris, moss · Awake', control: kit.html.switch({ label: 'Awake', checked: true }) },
    awakeRow(MINI(!!o.paired), { on: new Set(), failed: new Set() }),
    { label: 'build-box', sub: 'nina · Awake', control: kit.html.switch({ label: 'Awake', checked: true }) }] }) + '</div>';
  return head + kinds + list;
}
const settings = (o: Parameters<typeof general>[0] & { menu?: boolean } = {}) => async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', left: 'rail', right: 'closed' }); await c.wait(300);
  c.hx.emit('hx:open-settings', { section: 'general', from: 'lab' }); await c.wait(800);
  const page = c.$('#hx-settings .k7-dialog__page'), body = page.querySelector('.k7-page__body') ?? page;
  const added = nodes(general(o)); for (const n of added) body.append(n);
  blur(); await c.wait(200);
  page.scrollTop = o.paired ? page.scrollHeight : (added[0] as HTMLElement).offsetTop - page.offsetTop;   /* the list once paired; else This computer's head at the top */
  await c.wait(300);
  if (!o.menu) return;
  await menuAt(c, c.$('[data-lab-default]'), { label: 'Where bots work', variant: 'list', place: 'below', align: 'end', entries: PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: r.value === 'here' })) });
};

/* ───────── 5. a bot's own choice, in its sheet ───────── */
type Pick = 'default' | 'menu' | 'own';
const sheetSection = (k: Pick): string => '<div class="k7-section bt-sec" data-lab-computer role="group" aria-label="Computer">' + kit.html.sectionHead({ title: 'Computer', disclosure: true, value: k === 'own' ? 'Mac mini' : 'default' }) +
  kit.html.field({ id: 'lab-works-on', label: 'Works on', boxed: true, hint: k === 'own' ? 'Only iris. The default is this computer.' : 'This computer, its own container', control: kit.html.selectorItem({ variant: 'field', label: 'Works on', value: k === 'own' ? 'Mac mini' : 'Uses the default', attrs: { 'data-lab-where': '' } }) }) + '</div>';
const sheet = (k: Pick) => async (c: AppCtx): Promise<void> => {
  await open()(c); c.hx.emit('hx:bot-settings', { open: true, from: 'lab' }); await c.wait(700);
  const body = c.$('#hx-view-bots .k7-pane__body'), look = body.querySelector('[data-name="look"]');
  body.insertBefore(node(sheetSection(k)), look?.nextElementSibling ?? null);
  blur(); await c.wait(k === 'menu' ? 1200 : 400);   /* the sheet settles first: a menu opened while it slides in closes again */
  if (k !== 'menu') return;
  await menuAt(c, c.$('[data-lab-where]'), { label: 'Works on', variant: 'list', place: 'below', align: 'start',
    entries: [{ label: 'Uses the default', desc: 'This computer', value: 'default', role: 'menuitemradio', checked: true }, '-', ...PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: false }))] });
};

/* ───────── 6. adding a server you rent (owner, 12 Dec 2026, ADR-0070; one flow, owner, 14 Dec 2026): the address, and nothing else unless needed: the
   password once when the person's own keys did not get in. boopis finds out what runs there and does the rest; bots there run each in its own computer ───────── */
type Add = 'address' | 'unreachable' | 'password' | 'wrong' | 'setting-up' | 'failed' | 'added' | 'install' | 'update';
/* every state is the module's own markup (modules/settings/computer-setup.ts) */
const LIVE_VALUES: Record<Add, Parameters<typeof serverDialog>[1]> = {
  address: { address: '203.0.113.24' }, unreachable: { address: '203.0.113.24', error: 'The server did not answer. Check the address.' },
  password: { name: '203.0.113.24' }, wrong: { name: '203.0.113.24', error: 'That password didn\'t work.' },
  'setting-up': { name: '203.0.113.24', setup: { state: 'running', stage: 'boopis', done: 1, total: 3, reason: null } },
  failed: { name: '203.0.113.24' }, added: { name: '203.0.113.24', bots: ['iris', 'moss'] }, install: { name: 'build-box' }, update: { name: 'build-box' }
};
const STEP: Record<Add, Parameters<typeof serverDialog>[0]> = { address: 'address', unreachable: 'address', password: 'password', wrong: 'password', 'setting-up': 'setting-up', failed: 'failed', added: 'added', install: 'install', update: 'update' };
const addServer = (a: Add): string => serverDialog(STEP[a], LIVE_VALUES[a], 'lab-add');

/* ───────── 7. pairing a computer of yours: boopis on it sets it up, and a code both computers show confirms the pair ───────── */
type Pair = 'wait' | 'lend' | 'code-here' | 'code-there' | 'address' | 'tailnet';
/* every state is the module's own markup (modules/settings/computer-pair.ts): the lend dialog shows SSH, and waking and Docker where this computer can do them */
const PAIRING: Record<Pair, { id: string; v: PairValues }> = {
  wait: { id: 'lab-pair', v: {} }, lend: { id: 'lab-lend', v: { wake: true, docker: true } },
  'code-here': { id: 'lab-code', v: { name: 'Mac mini', code: '418207' } }, 'code-there': { id: 'lab-code', v: { peer: 'your work laptop', code: '418207' } },
  address: { id: 'lab-pair-address', v: { name: 'Mac mini', address: '198.51.100.7' } }, tailnet: { id: 'lab-pair-address', v: { name: 'Mac mini', address: '', tailnet: 'mac-mini' } }
};
const pairing = (k: Pair): string => pairDialog(k, PAIRING[k].v, PAIRING[k].id);
const dialog = (html: string) => async (c: AppCtx): Promise<void> => { await open()(c); showDialog(c, html); blur(); await c.wait(500); };

/* ───────── 8. the first run's "where bots work" (owner, 11 Dec 2026): the three places as equals and Later; a pick opens its setup in place ───────── */
const base = (firstRun as Story).states['O-B04 where bots work'] as State;
const there = (tags: State['tags'], note: string, then: (c: AppCtx) => void | Promise<void>): State => ({ ...base, tags, note,
  ...(base.app ? { app: { ...base.app, setup: async (c: AppCtx): Promise<void> => { await base.app?.setup?.(c); await then(c); blur(); await c.wait(500); } } } : {}) });
const FOOT = 'Change it any time in Settings, General.';
/* This computer's setup is the live card's own (needs the host's place); the other two are the module's markup */
const HERE = (): string => kit.html.askCard({ variant: 'form', ask: 'Bots work here, each in a container', word: { text: '' }, fields: kit.html.card({ rows: [{ label: 'Containers', sub: DOCKER.missing.sub, wrap: true }] }), answers: [{ label: 'Install Docker', primary: true }, { label: 'Later', value: 'later' }], foot: FOOT, attrs: { 'data-lab-setup': '' } });
const setupCard = (k: Kind): string => (k === 'here' ? HERE() : otherCard(k, '203.0.113.24'));
const placeHTML = (picked?: Kind): string => '<div data-ob="place" data-lab-place style="display: flex; flex-direction: column; gap: var(--sp-3); width: 100%;">' + kindTiles(picked) + (picked ? setupCard(picked) : laterRow) + '</div>';
const place = (picked?: Kind) => (c: AppCtx): void => { c.$('[data-ob="place"]').replaceWith(node(placeHTML(picked))); };
/* the pick as the kit moves it: Flip carries the tiles to their compact places, Presence brings the setup in where Later stood; reduced
   motion makes both a short opacity dip. A frame is the motion paused `at` ms in */
const choosing = (at: number | 'press') => async (c: AppCtx): Promise<void> => {
  place()(c); await c.wait(300);
  /* a slow machine may still be bringing the question in: start the pick only once every presence has settled */
  for (let i = 0; i < 120 && c.$('#hx-app').querySelector('[data-presence="entering"]'); i++) await frames(1);
  const box = c.$('[data-lab-place]'), tiles = c.$('[data-lab-kinds]'), pick = tiles.querySelector<HTMLElement>('[data-value="here"]');
  if (!pick) return;
  if (at === 'press') { pick.setAttribute('data-lab-press', ''); return; }
  const setup = node(setupCard('here')); setup.hidden = true;
  /* every animation the pick starts is held `at` ms in the moment it is made, so no machine is too slow or too fast to draw the same frame */
  const proto = (box.ownerDocument.defaultView ?? window).Element.prototype, animate = proto.animate;
  proto.animate = function (this: Element, ...args: Parameters<Element['animate']>): Animation {
    const a = animate.apply(this, args); a.pause(); a.currentTime = at; return a;
  };
  try {
    void kit.flip(tiles.querySelectorAll('.k7-tiles__lab'), () => {
      tiles.setAttribute('data-compact', ''); pick.setAttribute('aria-expanded', 'true');
      for (const w of tiles.querySelectorAll('.k7-tiles__lab > [data-kit~="StatusWord"]')) w.remove();
      box.querySelector('[data-lab-later]')?.replaceWith(setup);
    });
    void kit.presence(setup, true);
    /* the kit starts the motion in a later read/write batch, a slow machine many frames later: keep the hold until the setup is entering
       and the tiles are moving, whatever the frame count */
    const started = (): boolean => setup.dataset['presence'] === 'entering' && tiles.getAnimations({ subtree: true }).length > 0;
    for (let i = 0; i < 600 && !started(); i++) await frames(1);
    await frames(2);
  } finally { proto.animate = animate; }
  await frames(2);
};

const story: Story = {
  id: 'v7/bots-computer-setup', title: 'The bot\'s computer: where it is set up (design, for the owner)', area: 'bots', kind: 'surface', covers: [], scope: '#hx-app', mock: MOCK,
  states: {
    '5a Settings, General': st(['typical'], settings(), 'the default; Docker; other computers may send bots here (off: later); the three kinds as equals'),
    '5b the default: choosing': st(['open'], settings({ menu: true }), 'this computer, a computer of yours, a server you rent', { anchor: '[data-lab-default]', layer: '[data-kit~="Menu"]' }),
    '5c Settings: Docker missing': st(['empty'], settings({ docker: 'missing' }), 'Install Docker; the system asks for the password'),
    '5d Settings: installing Docker': st(['loading'], settings({ docker: 'installing' }), 'the install\'s progress'),
    '5e Settings: Docker failed': st(['error'], settings({ docker: 'failed' }), 'what to do'),
    '5f bot: uses the default': st(['typical'], sheet('default'), 'the bot\'s sheet until its computer is changed'),
    '5g bot: choosing': st(['open'], sheet('menu'), 'the default, or one computer of its own', { anchor: '[data-lab-where]', layer: '[data-kit~="Menu"]' }),
    '5h bot: its own computer': st(['variant'], sheet('own'), 'an override: only this bot works there'),
    '6a add a server': st(['typical', 'owner'], dialog(addServer('address')), 'an address, and that is all: host, user@host or host:port (owner, 14 Dec 2026)'),
    '6b add a server: can\'t reach it': st(['error'], dialog(addServer('unreachable')), 'the server did not answer'),
    '6c add a server: its password': st(['variant'], dialog(addServer('password')), 'only when the person\'s own keys did not get in: the password once, or a key file (the lead\'s words, owner delegated 14 Dec 2026)'),
    '6d add a server: wrong password': st(['error'], dialog(addServer('wrong')), 'the password did not work'),
    '6e add a server: setting it up': st(['loading'], dialog(addServer('setting-up')), 'boopis puts its engine and itself there, or joins the one that runs; Docker for the bots\' computers'),
    '6f add a server: setup didn\'t finish': st(['error'], dialog(addServer('failed')), 'the one line; the reason goes to Diagnostics (the lead\'s words)'),
    '6g add a server: ready': st(['success'], dialog(addServer('added')), 'the server with its bots, each in its own computer'),
    '6h add a server: install boopis there': st(['variant'], dialog(addServer('install')), 'boopis asks before it puts itself on the server (owner, 12 Dec 2026)'),
    '6i add a server: update boopis there': st(['variant'], dialog(addServer('update')), 'an older boopis is already there: Update, not Install (owner delegated, 13 Dec 2026)'),
    '7a computer of yours: waiting': st(['loading'], dialog(pairing('wait')), 'on this computer: what to do on the other one, then wait; or, quietly, another network'),
    '7b computer of yours: lend it': there(['typical'], 'on the other computer, boopis just installed: what it will do, and a clear yes', (c) => { showDialog(c, pairing('lend')); }),
    '7c computer of yours: the code here': st(['variant'], dialog(pairing('code-here')), 'on this computer: the code both show'),
    '7d computer of yours: the code there': there(['variant'], 'on the other computer: the same code', (c) => { showDialog(c, pairing('code-there')); }),
    '7e computer of yours: paired': st(['success'], settings({ paired: true }), 'done: the Mac mini in the list, awake'),
    '7f computer of yours: another network': st(['variant', 'owner'], dialog(pairing('address')), 'reached by its address, as a server is; the code still confirms it (owner, 11 Dec 2026)'),
    '7g computer of yours: on your tailnet': st(['variant', 'owner'], dialog(pairing('tailnet')), 'its tailnet name, offered where the host can see it'),
    '8a onboarding: where bots work': there(['typical', 'owner'], 'the three places as equals, and Later (owner, 11 Dec 2026)', place()),
    '8b choosing: pressed': there(['open'], 'the strip\'s second frame: This computer held down (the render holds the pointer on it)', choosing('press')),
    '8d choosing: settled': there(['open'], 'the strip: the tiles nearly settled', choosing(260)),
    '8e this computer: set up': there(['variant'], 'the strip\'s end, and this computer\'s setup: Docker checked, and boopis offers to install it', place('here')),
    '8f a server you rent: set up': there(['variant'], 'a server\'s setup in place: the server form', place('server')),
    '8g a computer of yours: set up': there(['variant'], 'a computer of yours in place: the pairing steps', place('yours')),
    '9a change the default: move the bots': st(['variant', 'owner'], dialog(moveDialog(3, 'This computer', 'build-box', 'lab-move')), 'asked once, after the person changes where bots work and bots work on the old place: move them or keep them (owner, 14 Dec 2026; the lead\'s words)'),
    '9b change the default: one bot': st(['variant'], dialog(moveDialog(1, 'This computer', 'build-box', 'lab-move')), 'the same question for one bot: Move it, Keep it')
  }
};
export default story;
