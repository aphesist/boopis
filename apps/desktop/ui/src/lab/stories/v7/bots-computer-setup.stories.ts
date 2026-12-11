/* Where the bot's computer is set up, a design round for the owner (no board draws it but O-B06; nothing is built): Settings, General,
   a bot's own choice, Docker, adding a server you rent, pairing a computer of yours, and the onboarding's offer. Kit parts only. */
import { kit } from '@boopis/ui';
import type { AppCtx, State, Story } from '../../types';
import { blur, MOCK, node, nodes, open, showDialog, st } from '../../computer-fixtures';
import firstRun from './first-run-app.stories';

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
  { label: 'build-box', desc: 'A server you rent', value: 'server-build-box' }
];
/* the three kinds, equal (owner, 11 Dec 2026): the Tiles' Settings form, as Models' "Add another" draws its labs */
const KINDS = kit.html.tiles({ variant: 'labs', label: 'Places bots can work', tiles: [
  { label: 'This computer', value: 'here', icon: 'computer', word: { text: 'Containers' } },
  { label: 'A server you rent', value: 'server', icon: 'terminal', word: { text: 'Over SSH' } },
  { label: 'A computer of yours', value: 'yours', icon: 'plug', word: { text: 'Paired by a code' } }] });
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
  kit.openMenu(c.$('[data-lab-default]'), { label: 'Where bots work', variant: 'list', place: 'below', align: 'end', entries: PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: r.value === 'here' })) });
  await c.wait(400);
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
  kit.openMenu(c.$('[data-lab-where]'), { label: 'Works on', variant: 'list', place: 'below', align: 'start',
    entries: [{ label: 'Uses the default', desc: 'This computer', value: 'default', role: 'menuitemradio', checked: true }, '-', ...PLACES.map((r) => ({ ...r, role: 'menuitemradio', checked: false }))] });
  await c.wait(400);
};

/* ───────── 6. adding a server you rent: the host's SSH form (ADR-0067) ───────── */
type Add = 'form' | 'trust' | 'unreachable' | 'refused';
const PUBLIC = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK7mQ2vTn4Lw8pXe3sYbR1cJ9dHfU6aZo0gV5kNqE2xW boopis';
const FINGERPRINT = 'SHA256:p4Vt9wq2LxN7cRj3mZ8sKdY1eHb6uGfA0oTiQ5nWvXk';
function addServer(a: Add): string {
  const f = (id: string, label: string, value: string, more: Record<string, unknown> = {}): string => kit.html.field({ id: 'lab-add-' + id, label, value, ...more });
  const keyPart = a === 'trust'
    ? p('The server answered with this key. If your host shows the same one, trust it.') + kit.html.well({ kind: 'code', text: FINGERPRINT, label: 'The server\'s key', attrs: { 'data-wrap': '' } })
    : kit.html.field({ id: 'lab-add-key', label: 'Key', control: kit.html.segmented({ label: 'Key', items: [{ value: 'make', label: 'Make one' }, { value: 'file', label: 'Use a key file' }], value: 'make' }) }) +
      kit.html.field({ id: 'lab-add-pub', ariaLabel: 'The new key, to copy', hint: 'Put this key on the server for that user, then test.', control: kit.html.well({ kind: 'code', text: PUBLIC, label: 'The new key, to copy', attrs: { 'data-wrap': '' } }),
        ...(a === 'refused' ? { error: 'The server refused the key. Put it on the server for deploy, then test again.' } : {}) });
  return kit.html.dialog({
    title: 'Add a server', id: 'lab-add', scrim: false,
    body: p('A server you rent. Bots reach it with a key, never a password.') +
      f('name', 'Name', 'build-box') + f('host', 'Address', '203.0.113.24', a === 'unreachable' ? { error: 'The server did not answer. Check the address and the port.' } : {}) +
      '<div style="display: flex; gap: var(--sp-3);"><div style="flex: 0 0 calc(var(--ctl) * 3);">' + f('port', 'Port', '22') + '</div><div style="flex: 1 1 auto; min-width: 0;">' + f('user', 'User', 'deploy') + '</div></div>' + keyPart,
    actions: a === 'trust' ? [{ label: 'Cancel', variant: 'ghost' }, { label: 'Trust and add', variant: 'primary' }] : [{ label: a === 'form' ? 'Test' : 'Test again' }, { label: 'Add', variant: 'primary', disabled: true, tip: 'Test it first' }]
  });
}

/* ───────── 7. pairing a computer of yours: boopis on it sets it up, and a code both computers show confirms the pair ───────── */
type Pair = 'wait' | 'lend' | 'code-here' | 'code-there';
const CODE = '<p class="k7-type-2xl k7-mono" style="text-align: center;">418 207</p>';
const steps = (rows: { label: string; sub: string; control?: string }[]): string => kit.html.card({ rows: rows.map((r) => ({ ...r, wrap: true })) });
function pairing(k: Pair): string {
  if (k === 'wait') return kit.html.dialog({ title: 'Add a computer of yours', id: 'lab-pair', scrim: false,
    body: p('A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.') +
      steps([{ label: 'Install boopis on it', sub: 'The same app as this one' }, { label: 'Choose Lend this computer', sub: 'In its first run, or in its Settings, General' }, { label: 'Check the code', sub: 'Both computers show the same one' }]) +
      '<div style="display: grid; place-items: center; padding-block: var(--sp-4);">' + kit.html.orbit({ label: 'Waiting for it on your network' }) + '</div>',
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

/* ───────── 8. the other computer's boopis, just installed: its first run is the background; it may lend itself (O-B06's follow-up) ───────── */
const base = (firstRun as Story).states['O-B04 where bots work'] as State;
const there = (tags: State['tags'], note: string, then: (c: AppCtx) => void): State => ({ ...base, tags, note,
  ...(base.app ? { app: { ...base.app, setup: async (c: AppCtx): Promise<void> => { await base.app?.setup?.(c); then(c); blur(); await c.wait(500); } } } : {}) });
const offer = (c: AppCtx): void => {
  const ask = kit.html.askCard({ variant: 'choices', heading: true, ask: 'Can your other computers send bots here?', something: false, foot: 'Change it any time in Settings, General.', choices: [
    { label: 'Yes, turn it on now', hint: 'boopis turns on SSH, and waking over the network', value: 'now' },
    { label: 'Later', hint: 'in Settings, General', value: 'later' },
    { label: 'No, use another way', hint: 'a server you rent, or only this computer', value: 'other' }] });
  c.$('[data-ob="place"]').replaceWith(...nodes(kit.html.bubble({ kind: 'user', text: 'This computer, in a container' }) + kit.html.bubble({ kind: 'agent', text: 'Setting it up in the background. One more thing:' }) + ask));
};

const story: Story = {
  id: 'v7/bots-computer-setup', title: 'The bot\'s computer: where it is set up (design, for the owner)', area: 'bots', kind: 'surface', covers: [], scope: '#hx-app', mock: MOCK,
  states: {
    '5a Settings, General': st(['typical'], settings(), 'the default; Docker; other computers may send bots here (off: later); the three kinds as equals'),
    '5b the default: choosing': st(['open'], settings({ menu: true }), 'this computer, a computer of yours, a server you rent'),
    '5c Settings: Docker missing': st(['empty'], settings({ docker: 'missing' }), 'Install Docker; the system asks for the password'),
    '5d Settings: installing Docker': st(['loading'], settings({ docker: 'installing' }), 'the install\'s progress'),
    '5e Settings: Docker failed': st(['error'], settings({ docker: 'failed' }), 'what to do'),
    '5f bot: uses the default': st(['typical'], sheet('default'), 'the bot\'s sheet until its computer is changed'),
    '5g bot: choosing': st(['open'], sheet('menu'), 'the default, or one computer of its own'),
    '5h bot: its own computer': st(['variant'], sheet('own'), 'an override: only this bot works there'),
    '6a add a server': st(['typical'], dialog(addServer('form')), 'name, address, port, user, and a key boopis makes'),
    '6b add a server: check its key': st(['success'], dialog(addServer('trust')), 'after Test: the server\'s key to confirm'),
    '6c add a server: can\'t reach it': st(['error'], dialog(addServer('unreachable')), 'the server did not answer'),
    '6d add a server: key refused': st(['error'], dialog(addServer('refused')), 'the server refused the key'),
    '7a computer of yours: waiting': st(['loading'], dialog(pairing('wait')), 'on this computer: what to do on the other one, then wait'),
    '7b computer of yours: lend it': there(['typical'], 'on the other computer, boopis just installed: what it will do, and a clear yes', (c) => { showDialog(c, pairing('lend')); }),
    '7c computer of yours: the code here': st(['variant'], dialog(pairing('code-here')), 'on this computer: the code both show'),
    '7d computer of yours: the code there': there(['variant'], 'on the other computer: the same code', (c) => { showDialog(c, pairing('code-there')); }),
    '7e computer of yours: paired': st(['success'], settings({ paired: true }), 'done: the Mac mini in the list, awake'),
    '8 onboarding: other computers': there(['variant', 'owner'], 'after where bots work: boopis turns SSH on now, later, or another way (owner, 11 Dec 2026)', offer)
  }
};
export default story;
