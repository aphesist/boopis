/* Settings > Connectors: the MCP servers Hermes has (docs/CONNECTORS.md), and how to add one. Adding is three forms in the
   card family (docs/FORMS.md): the inputs (a collection entry's setup values, a URL, or a command), the review (the `connector`
   card: exactly what will be added, the command and its arguments, the hosts it reaches, the pinned version, the config diff,
   the keys it needs as secret fields), and, when the server signs in with OAuth, a `signin` card. Every change goes through the
   host, which validates it again and drives Hermes's own mechanisms; this view knows no Hermes file and holds no key (a key
   goes from its field to the host's keychain and no further).

   The full page on the v7 kit (step 7b; board 14 names the page, board 15 draws its rows): a search Field over everything on it; the
   connectors installed as the Store's item rows (a tile of letters, the name, where it runs, its state as a StatusWord, its Switch,
   and More with Test and Remove; Sign in as the row's one action when it needs one); boopis's collection as item rows in two columns
   with Add (a connector with several ways opens a Menu that says what each does and reaches); then the other ways to add, a Card of
   rows. For one bot, the page is that bot's (a select at its top). */
import { STORE_ITEM } from '../core/engine-words';
import { unlessEngine } from './errors';
import { connectorKey, itemTile, kit } from '@boopis/ui';
import type { ItemRef } from '@boopis/ui';
import type { RowOpts } from '@boopis/ui';
import { reduced } from '../core/dom';
import { logger } from '../core/log';
import '../modules/cards';
import { useFormsHost } from '../modules/cards/forms-host';
import type { FormSpec } from '../data';
import { clipSpots, tipsIfClipped, watchCuts } from '../core/clip';
import { connectorSigninForm } from './forms';
import type { ConnectorCatalogEntry, ConnectorInfo, ConnectorInstall, ConnectorRequest, ConnectorSource, ConnectorTest, ConnectorsBridge } from './connectors-bridge';
import { NOT_CONNECTED, addConnector, didNotConnect, failedTest, formCard, installs, message, notConnected } from './connector-add';
export { textValues } from './connector-add';

const log = logger('connectors');

export interface ConnectorsDeps {
  bridge: ConnectorsBridge;
  notify: (text: string) => void;
  /** opens the store view ("Browse the store"); absent: the row is left out */
  openStore?: () => void;
  /** the bots a connector can be set up for, asked each time the tab shows; absent or empty: the choice is not drawn and the main profile's connectors are the only ones */
  bots?: () => readonly { id: string; name: string }[];
  /** the connectors of one bot (its own link); the bridge of the main profile is `bridge` */
  bridgeFor?: (bot: string) => ConnectorsBridge;
  /** the delay before the next card replaces one that just answered, so its receipt shows (0 in tests) */
  settle?: number;
}

/** a section's head with the id its section is named by */
const head = (id: string, title: string, count?: string): string => kit.html.sectionHead({ title, ...(count ? { count } : {}), attrs: { id } });
/** what to focus again after a redraw: the control's own handle */
const keyOf = (n: HTMLElement): string => { for (const a of ['data-conn-switch', 'data-conn-more', 'data-conn-signin', 'data-conn-remove']) { const v = n.getAttribute(a); if (v != null) return '[' + a + '="' + CSS.escape(v) + '"]'; } return ''; };
const plural = (n: number, one: string): string => String(n) + ' ' + one + (n === 1 ? '' : 's');

/** how a connector reads in the list: the word the design system's state vocabulary lets a row say, and its second line */
export interface ConnectorView {
  name: string; state: 'on' | 'off' | 'sign in' | 'plugin'; word: string; hint: string; canSignIn: boolean;
  /** the state word's tone: attention for what the person owes (a sign-in, a failure), busy while it connects */
  tone: 'attention' | 'busy' | null;
  /** where it runs: a server's host, or this computer; then its keys */
  where: string;
}
const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return url; } };
export function describeConnector(c: ConnectorInfo): ConnectorView {
  const shown = c.url ? hostOf(c.url) : 'On this computer';
  if (c.plugin) return { name: c.name, state: 'plugin', word: 'from a plugin', hint: `Plugin ${c.plugin} · ${shown}`.trim(), canSignIn: false, tone: null, where: `Plugin ${c.plugin} · ${shown}`.trim() };
  const needsSignIn = c.auth === 'oauth' && (c.needs_auth || c.oauth_tokens_present === false);
  const tools = c.tools === null || c.tools === undefined ? '' : `, ${String(c.tools)} tool${c.tools === 1 ? '' : 's'}`;
  let word: string;
  if (!c.enabled) word = 'off';
  else if (needsSignIn) word = 'needs sign-in';
  else if (c.status === 'connected') word = 'connected' + tools;
  else if (c.status === 'failed') word = 'failed to connect';
  else if (c.status === 'connecting') word = 'connecting';
  else if (c.status === 'lazy') word = 'connects when used';
  else word = 'not connected yet';
  const keys = c.secrets.length ? ` · ${String(c.secrets.length)} key${c.secrets.length === 1 ? '' : 's'} saved` : '';
  const tone = !c.enabled ? null : needsSignIn || c.status === 'failed' ? 'attention' : c.status === 'connecting' ? 'busy' : null;
  return { name: c.name, state: !c.enabled ? 'off' : needsSignIn ? 'sign in' : 'on', word, hint: `${word} · ${shown}${keys}`, canSignIn: c.enabled && needsSignIn, tone, where: `${shown}${keys}` };
}

/** what a connector's tile is drawn from: what it runs (its address, or its command and arguments), and its name */
export const connectorRef = (c: Pick<ConnectorInfo, 'name' | 'url' | 'command' | 'args'>): ItemRef => ({ name: c.name, collection: c.name, url: c.url ?? null, command: c.command ?? null, args: c.args });

/** a connector's tile: the kit's one rule (`itemTile`: its service's brand mark in colour, the owner, 27 November: conflict 30; else its
    letters); an installed one from the collection is lettered by the collection's name, so both lists agree */
export const tileOf = (ref: ItemRef, name: string): { markHTML: string } | { markText: string } => itemTile(ref, name);
const connectorTile = (c: Pick<ConnectorInfo, 'name' | 'url' | 'command' | 'args'>, name: string): { markHTML: string } | { markText: string } => tileOf(connectorRef(c), name);
/** the collection's entry an installed connector came from, by its name as one key ("github", "GitHub" and "github-mcp" are one) */
export const entryOf = <E extends Pick<ConnectorCatalogEntry, 'id' | 'name'>>(catalog: readonly E[], name: string): E | undefined => {
  const k = connectorKey(name);
  return k ? catalog.find((e) => connectorKey(e.id) === k || connectorKey(e.name) === k) : undefined;
};

/** every word of `query` is somewhere in `fields` (case aside); an empty query matches everything */
export function matches(query: string, ...fields: ReadonlyArray<string | null | undefined>): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}
/** a collection entry as its row says it: what it does, with the room to say it (QA F9: the publisher's name took the line's start; the
    install card and the search still name it); its ways to run at the end, or that it is added already (an installed connector of
    the same name, as the host names a collection install) */
export function collectionRow(c: Pick<ConnectorCatalogEntry, 'id' | 'name' | 'publisher' | 'description' | 'variants'>, installed: ReadonlySet<string>): { sub: string; end: string } {
  const ways = c.variants.map((v) => v.label.toLowerCase()).join(' · ');
  /* the ways it can run, by their own names while they are short; else how many there are (the menu names them) */
  return { sub: c.description.trim(), end: installed.has(c.id) ? 'added' : ways.length <= 24 ? ways : plural(c.variants.length, 'way') };
}

const stillSwitched = (name: string, on: boolean, why: string): string => `${name} did not connect and is ${on ? 'still on' : 'off'}.${why === NOT_CONNECTED ? '' : ' ' + why}`;
const OFF_UNTIL = 'It is off until it connects.';
/** what an install did, in lines a person reads: the host's steps, its test as the one sentence the store row says (the test's step
    carries the engine's words, which go to Diagnostics only) */
export function installLines(r: ConnectorInstall): string[] {
  const probe = r.steps.find((s) => s.id === 'test'), t = r.test;
  if (failedTest(r)) return [notConnected(t), r.test?.switched_off ? OFF_UNTIL : ''].filter(Boolean);
  const lines = r.steps.filter((s) => s !== probe).map((s) => `${s.title}: ${unlessEngine('hx.connectors.failed', s.detail || s.state)}`);
  if (t?.ok) lines.push(`Connected and found ${String(t.tools.length)} tool${t.tools.length === 1 ? '' : 's'}${t.tools.length ? ': ' + t.tools.slice(0, 8).map((x) => x.name).join(', ') + (t.tools.length > 8 ? ', …' : '') : ''}.`);
  else if (t) lines.push(notConnected(t));
  else if (probe) lines.push(notConnected({ ok: false, error: probe.detail } as ConnectorTest));
  return [...lines, ...r.notes];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}


/** Put the tab into `panel`. `refresh` asks the host again and drops any form that was open; call it each time the tab shows. */
export async function mountConnectors(panel: HTMLElement, deps: ConnectorsDeps): Promise<{ refresh: () => Promise<void> }> {
  /* who the tab is about: null is the main profile, else a bot's profile name. Every list, switch, test, add and removal goes to that one. */
  let target: string | null = null;
  const br = (): ConnectorsBridge => (target !== null && deps.bridgeFor ? deps.bridgeFor(target) : deps.bridge);
  const settle = deps.settle ?? (reduced() ? 200 : 700);
  panel.classList.add('hx-conn');
  const find = el('div', { class: 'hx-conn__find', role: 'search' });
  const forBot = el('section', { class: 'hx-set__part', 'aria-label': 'Connectors for', hidden: '' });
  const installed = el('section', { class: 'hx-set__part hx-conn__installed', 'aria-labelledby': 'hx-conn-installed-h' });
  const collection = el('section', { class: 'hx-set__part', 'aria-labelledby': 'hx-conn-coll-h' });
  const add = el('section', { class: 'hx-set__part', 'aria-labelledby': 'hx-conn-add-h' });
  const flow = el('section', { class: 'hx-set__part', 'aria-label': 'Add a connector', hidden: '' });
  panel.append(find, forBot, installed, collection, add, flow);
  let catalog: ConnectorCatalogEntry[] = [];
  let busy = false, trying: string | null = null;
  let query = '';
  let have: ConnectorInfo[] = [];
  /* one search over the tab: it narrows the installed connectors and the collection as you type */
  find.innerHTML = kit.html.field({ id: 'hx-conn-q', kind: 'search', ariaLabel: 'Find a connector', placeholder: 'Find a connector' });
  const qInput = find.querySelector<HTMLInputElement>('input');
  qInput?.addEventListener('input', () => { query = qInput.value; drawInstalledRows(); drawCollection(); });
  qInput?.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { const r = collection.querySelector<HTMLElement>('[data-add-entry]'); if (r) { e.preventDefault(); r.focus(); } } });

  const say = (text: string): void => {
    const s = installed.querySelector('[data-conn-status]');
    if (s) s.textContent = text;
  };
  const release = (): void => { useFormsHost(null); };
  const showList = async (): Promise<void> => {
    release();
    flow.hidden = true;
    flow.replaceChildren();
    installed.hidden = false;
    add.hidden = false;
    collection.hidden = !catalog.length;
    find.hidden = false;
    drawFor();
    await drawInstalled();
  };
  const showFlow = (...kids: Node[]): void => {
    installed.hidden = true;
    add.hidden = true;
    collection.hidden = true;
    find.hidden = true;
    forBot.hidden = true;
    flow.hidden = false;
    const back = kit.button({ label: 'Back to connectors', size: 28, variant: 'ghost' });
    back.addEventListener('click', () => { void showList(); });
    flow.replaceChildren(el('div', { class: 'hx-set__flow' }, ...kids, back));
  };
  const card = formCard;
  const later = (fn: () => void): void => { window.setTimeout(fn, settle); };

  /* ───────── for: the main profile or one bot ───────── */
  function drawFor(): void {
    const bots = deps.bots?.() ?? [];
    if (!bots.length || !deps.bridgeFor) { target = null; forBot.hidden = true; forBot.replaceChildren(); return; }
    if (target !== null && !bots.some((b) => b.id === target)) target = null;
    forBot.hidden = false;
    const who = target === null ? 'The main profile' : bots.find((b) => b.id === target)?.name ?? target;
    forBot.innerHTML = kit.html.card({ variant: 'settings', rows: [{
      label: 'Connectors for', ...(target === null ? { sub: 'Each bot keeps connectors of its own.' } : {}),
      control: kit.html.selectorItem({ variant: 'field', label: 'Connectors for', value: who, attrs: { id: 'hx-conn-for' } })
    }] });
    kit.wire(forBot);
    const pick = forBot.querySelector<HTMLElement>('#hx-conn-for') as HTMLElement;
    pick.addEventListener('click', () => {
      kit.openMenu(pick, { label: 'Connectors for', place: 'below', align: 'end', entries: [{ label: 'The main profile', value: '', role: 'menuitemradio', checked: target === null }, ...bots.map((b) => ({ label: b.name, value: b.id, role: 'menuitemradio', checked: target === b.id }))],
        onSelect: (v) => { pick.dispatchEvent(new CustomEvent('ui:change', { detail: { value: v }, bubbles: true })); } });
    });
    pick.addEventListener('ui:change', (e) => { const v = (e as CustomEvent<{ value: string }>).detail.value; target = v || null; void showList(); });
  }

  /* ───────── installed ───────── */
  let listError = '';
  async function drawInstalled(): Promise<void> {
    try { have = await br().list(); listError = ''; } catch (e) { have = []; listError = message(e); }
    drawInstalledRows();
    drawCollection();
  }
  function drawInstalledRows(): void {
    const keep = document.activeElement instanceof HTMLElement && installed.contains(document.activeElement) ? keyOf(document.activeElement) : '';
    const shown = have.filter((c) => matches(query, c.name, c.url, c.command, ...c.args, c.plugin));
    /* each is the Store's item row (an installed connector is the user's item: its own name is shown as it is, ADR-0031): its tile,
       its name, where it runs; at its end its state in the system's words, its Switch and More (Test, Remove); Sign in is its action */
    const rows = shown.map((c) => {
      const v = describeConnector(c), shownName = called(c.name);
      const word = trying === c.name ? kit.html.statusWord({ text: 'testing', pulse: true }) : kit.html.statusWord({ text: v.word, tone: v.tone === 'attention' ? 'owe' : 'neutral', ...(v.tone === 'busy' ? { pulse: true } : {}) });
      const end = c.plugin ? word : word + kit.html.switch({ checked: c.enabled, label: shownName + (c.enabled ? ' is on' : ' is off'), attrs: { 'data-conn-switch': c.name } }) +
        kit.html.iconButton({ icon: 'more', label: 'More for ' + shownName, haspopup: 'menu', attrs: { 'data-conn-more': c.name } });
      return kit.html.listRow({ variant: 'item', title: shownName, sub: v.where, ...connectorTile(c, shownName), endHTML: end,
        ...(v.canSignIn ? { action: 'Sign in', actionAttrs: { 'data-conn-signin': c.name, 'aria-label': 'Sign in to ' + shownName } } : {}), attrs: { [STORE_ITEM]: '', 'data-conn-row': c.name } });
    });
    const body = listError ? kit.html.emptyState({ text: 'The list could not be read: ' + listError })
      : !have.length ? kit.html.emptyState({ text: 'No connectors yet.' })
      : !shown.length ? kit.html.emptyState({ text: `None installed matches “${query.trim()}”.` })
      : '<div class="hx-conn__grid" data-one role="list" aria-labelledby="hx-conn-installed-h">' + rows.join('') + '</div>';
    installed.innerHTML = head('hx-conn-installed-h', 'Installed', have.length ? String(have.length) : undefined) + body + '<p class="k7-page__note" role="status" aria-live="polite" data-conn-status></p>';
    kit.wire(installed);
    const byName = new Map(have.map((c) => [c.name, c]));
    for (const sw of installed.querySelectorAll<HTMLButtonElement>('[data-conn-switch]')) sw.addEventListener('ui:change', (e) => { e.preventDefault(); void toggle(sw.dataset['connSwitch'] ?? '', !!(e as CustomEvent<{ value: boolean }>).detail.value); });
    for (const b of installed.querySelectorAll<HTMLElement>('[data-conn-signin]')) b.addEventListener('click', () => { void signinFlow(b.dataset['connSignin'] ?? ''); });
    for (const b of installed.querySelectorAll<HTMLElement>('[data-conn-more]')) b.addEventListener('click', () => {
      const c = byName.get(b.dataset['connMore'] ?? ''); if (!c) return;
      kit.openMenu(b, { label: 'More for ' + c.name, place: 'below', align: 'end', entries: [
        { label: 'Test', value: 'test', icon: 'play', attrs: { 'data-conn-test': c.name, 'aria-label': 'Test ' + c.name } },
        '-', { label: 'Remove', value: 'remove', danger: true, attrs: { 'data-conn-remove': c.name, 'aria-label': 'Remove ' + c.name } }
      ], onSelect: (v) => { if (v === 'test') void test(c.name); else removeFlow(c); } });
    });
    if (keep) installed.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true });
  }

  /* ───────── boopis's collection: one row per connector ───────── */
  function drawCollection(): void {
    collection.hidden = !catalog.length || !flow.hidden;
    if (!catalog.length) { collection.replaceChildren(); return; }
    const added = new Set(have.map((c) => c.name));
    const shown = catalog.filter((c) => matches(query, c.name, c.publisher, c.description, ...c.variants.map((v) => v.label)));
    /* a collection item keeps its own name and publisher, whatever they say (ADR-0031's store exception); Add is its action, and one
       already added says so */
    const rows = shown.map((c) => {
      const w = collectionRow(c, added);
      const several = c.variants.length > 1;
      /* one already added shows that it is, not Add again */
      return kit.html.listRow({ variant: 'item', title: c.name, ...(w.sub ? { sub: w.sub } : {}), ...tileOf({ name: c.name, collection: c.id }, c.name),
        ...(added.has(c.id) ? { endHTML: kit.html.statusWord({ text: 'added' }) } : { action: 'Add', actionAttrs: { 'data-add-entry': c.id, 'aria-label': 'Add ' + c.name, ...(several ? { 'aria-haspopup': 'menu' } : {}) } }),
        attrs: { [STORE_ITEM]: '' } });
    });
    collection.innerHTML = head('hx-conn-coll-h', 'From boopis\'s collection') + (rows.length ? '<div class="hx-conn__grid" role="list" aria-labelledby="hx-conn-coll-h">' + rows.join('') + '</div>' : '') +
      (query.trim() && !shown.length ? kit.html.emptyState({ text: `Nothing in boopis's collection matches “${query.trim()}”.` }) : '');
    kit.wire(collection);
    tipsIfClipped(clipSpots(collection));   /* measured at once, so every draw of the list carries the same tooltips */
  }
  /* a cut name or line is checked again whenever the collection's width changes */
  watchCuts(collection);
  /* choosing a connector: one way to run adds it at once; several open a menu that says what each one does and where it reaches */
  collection.addEventListener('click', (e) => {
    const row = (e.target as Element).closest<HTMLElement>('[data-add-entry]');
    if (!row) return;
    const c = catalog.find((x) => x.id === row.dataset['addEntry']); if (!c) return;
    const only = c.variants.length === 1 ? c.variants[0] : undefined;
    if (only) { void addFlow('catalog', { id: c.id, variant: only.id }); return; }
    kit.openMenu(row, {
      label: 'Ways to add ' + c.name, align: 'end', place: 'below',
      entries: [{ heading: 'Add ' + c.name }, ...c.variants.map((v) => ({ label: v.label, value: v.id, desc: v.missing ? `Needs ${installs([v.missing]).join('')}, which is not on this computer.` : `${v.summary} Reaches: ${v.reaches}.${v.pinned ? ' Pinned to ' + v.pinned + '.' : ''}` }))],
      onSelect: (v: string) => { void addFlow('catalog', { id: c.id, variant: v }); }
    });
  });

  const called = (name: string): string => entryOf(catalog, name)?.name ?? name;
  function startTest(name: string): void { trying = name; drawInstalledRows(); say(`Testing ${called(name)}…`); }
  async function toggle(name: string, on: boolean): Promise<void> {
    if (busy) return;
    busy = true;
    let after = '';
    if (on) startTest(name); else { have = have.map((c) => (c.name === name ? { ...c, enabled: false } : c)); drawInstalledRows(); }
    try {
      const t = await br().setEnabled(name, on);
      if (didNotConnect(t)) after = `${called(name)} is off: ${notConnected(t)}`;
      else deps.notify(`${called(name)} is ${on ? 'on' : 'off'} from the next session.`);
    } catch (e) {
      deps.notify(message(e));
    } finally { busy = false; trying = null; }
    await drawInstalled();
    say(after);
  }

  async function test(name: string): Promise<void> {
    if (busy) return;
    busy = true;
    startTest(name);
    let after = '';
    try {
      const t = await br().test(name);
      after = (t.ok ? `${called(name)}: connected, ${String(t.tools.length)} tool${t.tools.length === 1 ? '' : 's'}${t.tools.length ? ': ' + t.tools.slice(0, 8).map((x) => x.name).join(', ') : ''}.` : stillSwitched(called(name), have.find((c) => c.name === name)?.enabled ?? false, notConnected(t)));
    } catch (e) { after = `${called(name)}: ${message(e)}`; } finally { busy = false; trying = null; }
    drawInstalledRows();
    say(after);
  }

  /* ───────── sign in ───────── */
  function signinCard(name: string, provider: string, host: string, then: () => void): HTMLElement {
    const model = connectorSigninForm(name, provider, host);
    return card(model.spec, {
      submit: () => Promise.resolve(),
      cancel: () => Promise.resolve(),
      signin: async () => { await br().signin(name); later(then); },
      cancelSignin: async () => { await br().cancelSignin(name); }
    });
  }
  async function signinFlow(name: string): Promise<void> {
    let host = name;
    try { const c = (await br().list()).find((x) => x.name === name); try { if (c?.url) host = new URL(c.url).host; } catch { /* a URL Hermes holds that does not parse: the name stands */ } } catch { /* the card still works by name */ }
    showFlow(signinCard(name, name, host, () => { void showList(); }));
  }

  /* ───────── remove ───────── */
  function removeFlow(c: ConnectorInfo): void {
    const keys = c.secrets.length > 0;
    const spec: FormSpec = {
      id: 'connector.remove.' + c.name, kind: 'choice', title: `Remove ${c.name}?`, origin: { kind: 'host' }, defer: false,
      why: keys ? 'Its keys stay unless you delete them.' : 'Its sign-in goes with it.',
      schema: keys ? { properties: { keys: { type: 'string', title: 'Its keys', enum: ['keep', 'delete'], enumNames: ['Keep them in my keychain', 'Delete them too'], default: 'keep' } }, required: ['keys'] } : { properties: {} },
      submit: { label: 'Remove', hold: true }, cancel: { label: 'Keep it' }, receipt: `Removed ${c.name}`
    };
    showFlow(card(spec, {
      async submit(_id, outcome) {
        try {
          const r = await br().remove(c.name, outcome.values['keys'] === 'delete');
          deps.notify(`Removed ${c.name}.`); if (r.notes.length) log.info('removed ' + c.name, r.notes.join(' '));   /* a notice is one sentence: the host's notes go to the log */
        } catch (e) { throw new Error(message(e)); }
        later(() => { void showList(); });
      },
      cancel() { void showList(); return Promise.resolve(); }
    }));
  }

  /* ───────── add ───────── */
  async function addFlow(source: ConnectorSource, entry?: { id: string; variant: string }): Promise<void> {
    let end;
    try { end = await addConnector(br(), source, entry, showFlow, settle, entry ? { answered: 'You chose to add ' + called(entry.id) } : {}); } catch (e) { deps.notify(message(e)); return; }
    if (end.kind === 'installed') drawResult(end.into, end.report, end.request); else void showList();
  }

  function drawResult(into: HTMLElement, r: ConnectorInstall, request: ConnectorRequest): void {
    const failed = failedTest(r), list = el('ul', { class: 'hx-set__list' });
    for (const line of installLines(r)) list.append(el('li', {}, line));
    const kids: Node[] = [el('h3', { class: 'k7-shead' }, called(r.name) + (r.test?.ok ? ' is ready' : failed ? ' did not connect' : ' is added')), list];
    if (r.signin_needed) {
      let host = r.name;
      try { if (request.values['url']) host = new URL(request.values['url']).host; } catch { /* the name stands */ }
      kids.push(signinCard(r.name, r.name, host, () => { void showList(); }));
    } else {
      const done = kit.button({ label: 'Done', variant: 'primary', size: 28 });
      done.addEventListener('click', () => { void showList(); });
      if (failed) {
        const again = kit.button({ label: 'Test again', variant: 'tint', size: 28 });
        again.addEventListener('click', () => {
          kit.setBusy(again, true);
          void br().setEnabled(r.name, true).then((t) => { drawResult(into, { ...r, test: t, signin_needed: !!t?.signin_needed }, request); },
            (e: unknown) => { kit.setBusy(again, false); deps.notify(message(e)); });
        });
        kids.push(again);
      }
      kids.push(done);
    }
    into.replaceChildren(...kids);
    log.info('connector installed', r.name);
  }

  /* ───────── the add rows ───────── */
  function drawAdd(): void {
    const rows: RowOpts[] = [];
    if (deps.openStore) rows.push({ label: 'From the store', control: kit.html.button({ label: 'Browse the store', size: 28, variant: 'primary', attrs: { 'data-add-store': '' } }) });
    rows.push({ label: 'From a URL', sub: 'A remote server; its keys stay on this computer.', control: kit.html.button({ label: 'Add', size: 28, variant: 'tint', attrs: { 'data-add-url': '', 'aria-label': 'Add a connector from a URL' } }) });
    rows.push({ label: 'From a command', sub: 'Runs on this computer as you.', control: kit.html.button({ label: 'Add', size: 28, variant: 'tint', attrs: { 'data-add-command': '', 'aria-label': 'Add a connector from a command' } }) });
    add.innerHTML = head('hx-conn-add-h', catalog.length ? 'Other ways to add' : 'Add') + kit.html.card({ variant: 'settings', rows });
    kit.wire(add);
    add.querySelector('[data-add-store]')?.addEventListener('click', () => { deps.openStore?.(); });
    add.querySelector('[data-add-url]')?.addEventListener('click', () => { void addFlow('url'); });
    add.querySelector('[data-add-command]')?.addEventListener('click', () => { void addFlow('command'); });
  }

  try { catalog = await deps.bridge.catalog(); } catch (e) { log.warn('the collection did not load', e); }
  drawAdd();
  drawFor();
  collection.hidden = !catalog.length;
  await drawInstalled();
  return { refresh: showList };
}
