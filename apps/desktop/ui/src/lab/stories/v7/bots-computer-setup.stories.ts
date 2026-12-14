/* Where the bot's computer is set up, a design round for the owner (no board draws it but O-B06; nothing is built): Settings, General,
   a bot's own choice, Docker, adding a server you rent, pairing a computer of yours, and the onboarding's three places. Kit parts only. */
import { kit } from '@boopis/ui';
import type { AskAnswer } from '@boopis/ui';
import { frames } from '../../story';
import type { AppCtx, State, Story } from '../../types';
import { blur, menuAt, MOCK, node, nodes, open, showDialog, st } from '../../computer-fixtures';
import firstRun from './first-run-app.stories';
import { serverDialog } from '../../../modules/settings/computer-setup';

const p = (text: string): string => '<p class="k7-type-s">' + text + '</p>';   /* a dialog's words, on the fields' own edge */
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
/* the three kinds, equal (owner, 11 Dec 2026): the Tiles' Settings form, as Models' "Add another" draws its labs */
type Kind = 'here' | 'server' | 'yours';
const KIND_LIST: { label: string; value: Kind; icon: string; word: { text: string } }[] = [
  { label: 'This computer', value: 'here', icon: 'computer', word: { text: 'Containers' } },
  { label: 'A server you rent', value: 'server', icon: 'terminal', word: { text: 'Always on' } },
  { label: 'A computer of yours', value: 'yours', icon: 'plug', word: { text: 'Paired by a code' } }];
const KINDS = kit.html.tiles({ variant: 'labs', label: 'Places bots can work', tiles: KIND_LIST });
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
    { label: 'Mac mini', sub: o.paired ? 'Paired just now · Awake' : 'kai · Asleep', control: kit.html.switch({ label: 'Awake', checked: !!o.paired }) },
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

/* ───────── 6. adding a server you rent (owner, 12 Dec 2026, ADR-0070): the address first; boopis checks it; then the server already runs the
   engine (its access key) or it is empty (boopis sets it up over SSH once). Bots there run on the server's engine, each in its own computer ───────── */
type Add = 'address' | 'trust' | 'unreachable' | 'engine' | 'key-wrong' | 'empty' | 'refused' | 'setting-up' | 'added' | 'install' | 'admin' | 'update';
const PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK7mQ2vTn4Lw8pXe3sYbR1cJ9dHfU6aZo0gV5kNqE2xW boopis';
const FINGERPRINT = 'SHA256:p4Vt9wq2LxN7cRj3mZ8sKdY1eHb6uGfA0oTiQ5nWvXk';
const f = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string => kit.html.field({ id: 'lab-add-' + id, label, value, ...more });
const ADDRESS = (error?: string): string => f('host', 'Address', '203.0.113.24', error ? { error } : {});
const SERVER_WHY = 'A server you rent. Bots there keep working when this computer is off.';
const KEEPS = '<p class="k7-type-xs" style="color: var(--text-dim);">A bot there keeps its conversations, memory and keys on that server.</p>';
const setupRows = (done: number): string => kit.html.card({ rows: [['The engine', 'Bots run on it'], ['boopis', 'Rules and approvals'], ['Docker', 'A computer for each bot']].map(([label, sub], i) => ({
  label: label as string, sub: i < done ? 'Installed' : i === done ? 'Installing' : sub as string, wrap: true })) });
function serverBody(a: Add): string {
  switch (a) {
    case 'address': return p(SERVER_WHY) + ADDRESS() + KEEPS;
    case 'trust': return p('The server answered with this key. If your host shows the same one, trust it.') + ADDRESS() + kit.html.well({ kind: 'code', text: FINGERPRINT, label: 'The server\'s key', attrs: { 'data-wrap': '' } });
    case 'unreachable': return p(SERVER_WHY) + ADDRESS('The server did not answer. Check the address.') + KEEPS;
    case 'engine': case 'key-wrong': return p('The engine already runs there. Paste its access key.') + f('name', 'Name', 'build-box') + f('access', 'Access key', a === 'engine' ? '' : 'k7Qm2vTn4Lw8pXe3', { secret: true, placeholder: 'Paste the key',
      ...(a === 'key-wrong' ? { error: 'The server refused that access key.' } : {}) });
    case 'empty': case 'refused': return p('Nothing runs there yet. boopis sets it up once, over SSH.') + f('name', 'Name', 'build-box') +
      '<div style="display: flex; gap: var(--sp-3);"><div style="flex: 0 0 calc(var(--ctl) * 3);">' + f('port', 'Port', '22') + '</div><div style="flex: 1 1 auto; min-width: 0;">' + f('user', 'User', 'deploy') + '</div></div>' +
      kit.html.field({ id: 'lab-add-key', label: 'Key', control: kit.html.segmented({ label: 'Key', items: [{ value: 'make', label: 'Make one' }, { value: 'file', label: 'Use a key file' }], value: 'make' }) }) +
      kit.html.field({ id: 'lab-add-pub', ariaLabel: 'The new key, to copy', hint: 'Put this key on the server for that user, then test.', control: kit.html.well({ kind: 'code', text: PUBLIC, label: 'The new key, to copy', attrs: { 'data-wrap': '' } }),
        ...(a === 'refused' ? { error: 'The server refused the key. Put it on the server for deploy, then test again.' } : {}) });
    case 'admin': return p('The key works. To set up build-box, boopis needs the server\'s admin password once.') + f('admin', 'Admin password', '', { secret: true, hint: 'boopis uses it once and doesn\'t keep it.' });
    case 'update': return p('boopis will update itself on build-box.') + steps([{ label: 'Update boopis', sub: 'To keep your rules and approvals there' }]);
    case 'install': return p('boopis will put itself on build-box.') + steps([{ label: 'Install boopis', sub: 'To keep your rules and approvals there' }]);
    case 'setting-up': return p('Setting up build-box. This takes a few minutes.') + setupRows(1) + '<div class="k7-pane__note">' + kit.html.progress({ label: 'Setting up build-box', value: { read: 1, total: 3 }, caption: '1 of 3' }) + '</div>';
    default: return p('build-box is ready. Its bots run there, each in its own computer.') + kit.html.card({ rows: [
      { label: 'iris', sub: 'Its own computer on build-box', wrap: true },
      { label: 'moss', sub: 'Its own computer on build-box', wrap: true }] });
  }
}
const ADD_ACTIONS: Record<Add, { label: string; variant?: 'ghost' | 'primary'; disabled?: boolean; tip?: string }[]> = {
  address: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check', variant: 'primary' }],
  trust: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Trust and continue', variant: 'primary' }],
  unreachable: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Check again', variant: 'primary' }],
  engine: [{ label: 'Back', variant: 'ghost' }, { label: 'Add', variant: 'primary' }],
  'key-wrong': [{ label: 'Back', variant: 'ghost' }, { label: 'Try again', variant: 'primary' }],
  empty: [{ label: 'Back', variant: 'ghost' }, { label: 'Test' }, { label: 'Set it up', variant: 'primary', disabled: true, tip: 'Test it first' }],
  refused: [{ label: 'Back', variant: 'ghost' }, { label: 'Test again' }, { label: 'Set it up', variant: 'primary', disabled: true, tip: 'Test it first' }],
  'setting-up': [{ label: 'Cancel', variant: 'ghost' }],
  added: [{ label: 'Done', variant: 'primary' }],
  install: [{ label: 'Back', variant: 'ghost' }, { label: 'Install', variant: 'primary' }],
  admin: [{ label: 'Back', variant: 'ghost' }, { label: 'Set it up', variant: 'primary' }],
  update: [{ label: 'Back', variant: 'ghost' }, { label: 'Update', variant: 'primary' }]
};
/* the live states are the module's own markup (modules/settings/computer-setup.ts); the others stay drawn here */
const LIVE: Partial<Record<Add, Parameters<typeof serverDialog>[0]>> = { address: 'address', unreachable: 'unreachable', engine: 'engine', 'key-wrong': 'key-wrong', install: 'install', update: 'update' };
const addServer = (a: Add): string => { const live = LIVE[a]; return live ? serverDialog(live, a === 'address' || a === 'unreachable' ? { address: '203.0.113.24' } : { name: 'build-box' }, 'lab-add') : kit.html.dialog({ title: 'Add a server', id: 'lab-add', scrim: false, body: serverBody(a), actions: ADD_ACTIONS[a] }); };

/* ───────── 7. pairing a computer of yours: boopis on it sets it up, and a code both computers show confirms the pair ───────── */
type Pair = 'wait' | 'lend' | 'code-here' | 'code-there' | 'address' | 'tailnet';
const CODE = '<p class="k7-type-2xl k7-mono" style="text-align: center;">418 207</p>';
const steps = (rows: { label: string; sub: string; control?: string }[]): string => kit.html.card({ rows: rows.map((r) => ({ ...r, wrap: true })) });
const YOURS_STEPS = steps([{ label: 'Install boopis on it', sub: 'The same app as this one' }, { label: 'Choose Lend this computer', sub: 'In its first run, or in its Settings, General' }, { label: 'Check the code', sub: 'Both computers show the same one' }]);
/* the quiet way out of waiting (owner, 11 Dec 2026): a computer of yours on another network is reached by its address, as a server is */
const WAITING = '<div style="display: grid; justify-items: center; gap: var(--sp-2); padding-block: var(--sp-3) 0;">' + kit.html.orbit({ label: 'Waiting for it on your network' }) +
  kit.html.button({ label: 'On another network?', variant: 'ghost', size: 28 }) + '</div>';
function byAddress(tailnet: boolean): string {
  return kit.html.dialog({ title: 'Add a computer of yours', id: 'lab-pair-address', scrim: false,
    body: p('On another network, boopis reaches it by its address, as it reaches a server. It has to be on.') +
      (tailnet ? kit.html.card({ rows: [{ label: 'mac-mini', sub: 'On your tailnet, seen through Tailscale', wrap: true, control: tint('Use it') }] }) : '') +
      f('yname', 'Name', 'Mac mini') + f('yhost', 'Address', tailnet ? '' : '198.51.100.7', { placeholder: 'An address, or its name on your tailnet' }) +
      p('Then both computers show a code. boopis on it shares its key once the codes match.'),
    actions: [{ label: 'Back', variant: 'ghost' }, { label: 'Connect', variant: 'primary', ...(tailnet ? { disabled: true, tip: 'Add its address first' } : {}) }] });
}
function pairing(k: Pair): string {
  if (k === 'address' || k === 'tailnet') return byAddress(k === 'tailnet');
  if (k === 'wait') return kit.html.dialog({ title: 'Add a computer of yours', id: 'lab-pair', scrim: false,
    body: p('A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.') + YOURS_STEPS + WAITING,
    actions: [{ label: 'Cancel', variant: 'ghost' }] });
  if (k === 'lend') return kit.html.dialog({ title: 'Lend this computer', id: 'lab-lend', scrim: false,
    body: p('Bots from your work laptop will work here. boopis will:') +
      steps([{ label: 'Turn on SSH', sub: 'So your work laptop can reach this computer' }, { label: 'Turn on waking over the network', sub: 'So your work laptop can wake it. This computer can.' },
        { label: 'Install Docker', sub: 'So each bot gets its own container', control: kit.html.switch({ label: 'Install Docker', checked: true }) }]) +
      p('Your system will ask for your password.'),
    actions: [{ label: 'Not now', variant: 'ghost' }, { label: 'Yes, lend it', variant: 'primary' }] });
  const here = k === 'code-here';
  return kit.html.dialog({ title: here ? 'Pair with the Mac mini?' : 'Pair with your work laptop?', id: 'lab-code', scrim: false,
    body: p(here ? 'Check that the Mac mini shows this code too.' : 'Check that your work laptop shows this code too.') + CODE,
    actions: [{ label: 'They don\'t match', variant: 'ghost' }, { label: 'They match', variant: 'primary' }] });
}
const dialog = (html: string) => async (c: AppCtx): Promise<void> => { await open()(c); showDialog(c, html); blur(); await c.wait(500); };

/* ───────── 8. the first run's "where bots work" (owner, 11 Dec 2026): the three places as equals and Later; a pick opens its setup in place ───────── */
const base = (firstRun as Story).states['O-B04 where bots work'] as State;
const there = (tags: State['tags'], note: string, then: (c: AppCtx) => void | Promise<void>): State => ({ ...base, tags, note,
  ...(base.app ? { app: { ...base.app, setup: async (c: AppCtx): Promise<void> => { await base.app?.setup?.(c); await then(c); blur(); await c.wait(500); } } } : {}) });
const LATER: AskAnswer = { label: 'Later', value: 'later' };
const FOOT = 'Change it any time in Settings, General.';
const SETUP: Record<Kind, { ask: string; sub?: string; html: string; answers: AskAnswer[] }> = {
  here: { ask: 'Bots work here, each in a container', html: kit.html.card({ rows: [{ label: 'Containers', sub: DOCKER.missing.sub, wrap: true }] }), answers: [{ label: 'Install Docker', primary: true }, LATER] },
  server: { ask: 'A server you rent', sub: 'Bots there keep working when this computer is off.', html: ADDRESS(), answers: [{ label: 'Check', primary: true }, LATER] },
  yours: { ask: 'A computer of yours', sub: 'A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.', html: YOURS_STEPS + WAITING, answers: [LATER] }
};
/* the same Tiles as Settings, on the thread's ground as the goals' are; once one is open they sit compact, a mark beside each name, and
   pressing the open one shuts it again: the way back to the three */
const kinds = (picked?: Kind): string => kit.html.tiles({ variant: 'labs', label: 'Where bots work', compact: !!picked,
  tiles: KIND_LIST.map((t) => ({ label: t.label, value: t.value, icon: t.icon, opens: true, chosen: t.value === picked, ...(picked ? {} : { word: t.word }) })), attrs: { 'data-lab-kinds': '' } });
const setupCard = (k: Kind): string => kit.html.askCard({ variant: 'form', ask: SETUP[k].ask, word: { text: '' }, ...(SETUP[k].sub ? { sub: SETUP[k].sub } : {}), fields: SETUP[k].html, answers: SETUP[k].answers, foot: FOOT, attrs: { 'data-lab-setup': '' } });
const LATER_ROW = '<div data-lab-later style="display: flex; align-items: center; gap: var(--sp-3);">' + kit.html.chip({ label: 'Later', variant: 'answer', value: 'later' }) + '<span class="k7-type-xs" style="color: var(--text-dim);">' + FOOT + '</span></div>';
const placeHTML = (picked?: Kind): string => '<div data-ob="place" data-lab-place style="display: flex; flex-direction: column; gap: var(--sp-3); width: 100%;">' + kinds(picked) + (picked ? setupCard(picked) : LATER_ROW) + '</div>';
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
    '6a add a server': st(['typical', 'owner'], dialog(addServer('address')), 'the address first; boopis checks it (owner, 12 Dec 2026)'),
    '6b add a server: check its key': st(['success'], dialog(addServer('trust')), 'after Check: the server\'s key to confirm'),
    '6c add a server: can\'t reach it': st(['error'], dialog(addServer('unreachable')), 'the server did not answer'),
    '6d add a server: key refused': st(['error'], dialog(addServer('refused')), 'an empty server: the server refused the key boopis made'),
    '6e add a server: it runs the engine': st(['variant'], dialog(addServer('engine')), 'the engine is already there: its access key, pasted'),
    '6f add a server: it\'s empty': st(['variant'], dialog(addServer('empty')), 'nothing there yet: a user, and a key boopis makes'),
    '6g add a server: setting it up': st(['loading'], dialog(addServer('setting-up')), 'boopis installs the engine, itself and Docker, once'),
    '6h add a server: ready': st(['success'], dialog(addServer('added')), 'the server with its bots, each in its own computer'),
    '6i add a server: access key wrong': st(['error'], dialog(addServer('key-wrong')), 'the engine refused the access key'),
    '6j add a server: install boopis there': st(['variant'], dialog(addServer('install')), 'the engine is already there: boopis asks before it puts itself on the server (owner, 12 Dec 2026)'),
    '6k add a server: admin password': st(['variant'], dialog(addServer('admin')), 'after the test passed: the admin password, once, only for Set it up (owner delegated, 13 Dec 2026)'),
    '6l add a server: update boopis there': st(['variant'], dialog(addServer('update')), 'an older boopis is already on the engine: Update, not Install (owner delegated, 13 Dec 2026)'),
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
    '8g a computer of yours: set up': there(['variant'], 'a computer of yours in place: the pairing steps', place('yours'))
  }
};
export default story;
