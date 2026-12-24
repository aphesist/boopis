import { card as hostCard, kit, labMark, signinButton } from '@boopis/ui';
import type { RowOpts } from '@boopis/ui';
import '../modules/cards';
import { useFormsHost } from '../modules/cards/forms-host';
import { esc } from '../core/dom';
import { entries, groups, listed, search as searchEntries, STATUS_WORDS } from '../data/providers';
import type { Entry, Way } from '../data/providers';
import type { FormSpec, FormsSource } from '../data';
import { startEndpointFlow } from './endpoint-form';
import type { FlowHandlers, FlowUi } from './endpoint-form';
import type { ProviderState, ProvidersBridge } from './providers-bridge';
import { mountChatgptSignin } from './chatgpt-signin';
import type { ChatgptBridge } from './chatgpt-signin';
import { localUseNote, useLocalRuntime } from './local-runtime';
import { commands } from './bindings';
import type { ConnectorLogin, InstallHint } from './bindings';
import { keyForm, keyHint } from './provider-key';
import { brandOf } from './signin-brands';
import { focusForm } from '../modules/cards/form';

export type Filter = 'all' | 'connected' | 'signin' | 'key' | 'local' | 'custom';
export const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: 'all', label: 'All' }, { value: 'connected', label: 'Connected' }, { value: 'signin', label: 'Sign in' },
  { value: 'key', label: 'API key' }, { value: 'local', label: 'On this computer' }, { value: 'custom', label: 'Custom' }
];

export type Do = 'key' | 'check' | 'remove' | 'signin' | 'signout' | 'continue' | 'recheck' | 'use' | 'endpoint' | 'copy' | 'guide';
export interface Action { do: Do; label: string; primary?: boolean; ghost?: boolean }

export type SigninMount = (host: HTMLElement, done: () => void) => { destroy: () => void };
const SIGNIN_CARDS = new Map<string, SigninMount>();
export function registerSigninCard(way: string, mount: SigninMount): void { SIGNIN_CARDS.set(way, mount); }

export interface ProvidersDeps {
  bridge: ProvidersBridge;
  login?: (provider: string) => Promise<ConnectorLogin>;
  chatgpt?: ChatgptBridge;
  notify: (text: string) => void;
  settle?: number;
  signinCards?: Readonly<Record<string, SigninMount>>;
  layout?: ProvidersLayout;
  onStates?: (states: ReadonlyMap<string, ProviderState>) => void;
  open?: (url: string) => Promise<void>;
  copy?: (text: string) => Promise<void>;
}

export interface ProvidersLayout {
  title: string;
  level?: 2 | 3;
  bare?: boolean;
  planHtml: (p: Plan, canSignin: (w: Way) => boolean, tailOpen: boolean) => string;
  back: string;
}

const CODE_WORDS: Readonly<Record<string, string>> = {
  'hx.provider.not_installed': 'Not installed', 'hx.provider.cli_failed': 'Did not start', 'hx.provider.needs_update': 'Needs an update', 'hx.provider.metered': 'Not your subscription',
  'hx.provider.key_rejected': 'Key refused', 'hx.provider.unreachable': 'Not reachable', 'hx.setup.subscription_unavailable': 'Unavailable'
};

export const CALM_CODES: ReadonlySet<string> = new Set(['hx.provider.needs_update', 'hx.provider.metered', 'hx.setup.subscription_unavailable']);
export const failed = (state: ProviderState | null | undefined): boolean => state?.status === 'error' && !CALM_CODES.has(state.code ?? '');

export const installActions = (hint: InstallHint): Action[] => [
  { do: 'copy', label: 'Copy command' }, { do: 'guide', label: hint.kind === 'update' ? 'Update guide' : 'Install guide', ghost: true }
];
export const installLineHtml = (hint: InstallHint, cls: string, ownLine = false): string =>
  `<p class="${cls}" data-install>In ${esc(hint.shell)}: ${ownLine ? '<br>' : ''}${kit.html.inlineChip({ kind: 'code', text: hint.command })}</p>`;

export function statusWord(state: ProviderState | null | undefined): string {
  if (!state) return 'Not read';
  if (state.status === 'connected') return state.plan ? `${STATUS_WORDS.connected} (${state.plan})` : STATUS_WORDS.connected;
  if (state.status === 'error') return CODE_WORDS[state.code ?? ''] ?? STATUS_WORDS.error;
  if (state.kind === 'local' && state.status === 'not_found' && state.checked_at == null) return 'Not checked';
  return STATUS_WORDS[state.status];
}

export function costHint(way: Way): string {
  if (way.kind !== 'key' || !/\bfree\b|subscription/i.test(way.hint)) return '';
  return /^[^.]*\./.exec(way.hint)?.[0] ?? way.hint;
}
export function hintOf(way: Way, state: ProviderState | null | undefined): string {
  if (way.kind === 'key' && state && state.status !== 'needs_key') return keyHint(state);
  return state?.detail ?? costHint(way);
}

export function actionsFor(way: Way, state: ProviderState | null | undefined, canSignin: boolean): Action[] {
  if (way.kind === 'custom') return [{ do: 'endpoint', label: 'Add endpoint', primary: true }];
  if (!state) return [];
  const s = state.status;
  switch (way.kind) {
    case 'key':
      if (s === 'needs_key') return [{ do: 'key', label: 'Add key', primary: true }];
      return [...(s === 'connected' ? [] : [{ do: 'check' as const, label: 'Check' }]), { do: 'key', label: 'Change key' }, { do: 'remove', label: 'Remove', ghost: true }];
    case 'local':
      return s === 'found_local' ? [{ do: 'use', label: 'Use', primary: true }] : [{ do: 'recheck', label: 'Check again' }];
    case 'signin': {
      const flow = way.signin?.flow;
      if (s === 'error' && state.code === 'hx.setup.subscription_unavailable') return [];
      if (s === 'connected') return flow === 'device_code' || flow === 'official_program' ? [{ do: 'signout', label: 'Sign out', ghost: true }] : [];
      if (flow === 'cli') {
        const out: Action[] = [];
        if (s === 'signed_out' || state.code === 'hx.provider.metered') out.push({ do: 'signin', label: 'Sign in', primary: true });
        if (state.install) out.push(...installActions(state.install));
        out.push({ do: 'recheck', label: 'Check again' });
        return out;
      }
      if (flow === 'cli_drive') return [{ do: 'recheck', label: 'Check again' }];
      if (s === 'signing_in') return canSignin ? [{ do: 'continue', label: 'Continue', primary: true }] : [];
      return canSignin ? [{ do: 'signin', label: 'Sign in', primary: true }] : [];
    }
  }
}

const matchesFilter = (f: Filter, way: Way, state: ProviderState | null | undefined): boolean =>
  f === 'all' || (f === 'connected' ? state?.status === 'connected' : f === way.kind);

export interface Row { entry: Entry; way: Way; state: ProviderState | null }
export interface Block {
  id: string; head: string; rows: Row[]; endpoints?: ProviderState[];
  entry?: string;
  info?: string;
}
export interface Plan { found: Row[]; main: Block[]; more: Block[]; flat: boolean; empty: boolean }

export const rowNote = (n: Way['notes'][number]): boolean => n.where === 'row' || n.kind === 'terms';
export const infoOf = (rows: readonly Row[]): string => rows.flatMap((r) => r.way.notes.filter(rowNote).map((n) => n.text)).join(' ');
export const isPlanLab = (e: Entry): boolean => e.ways.some((w) => w.kind === 'signin' && !w.hidden && w.signin?.flow !== 'cli_drive' && w.signin?.flow !== 'external_token');
const plansFirst = (list: readonly Entry[]): Entry[] => [...list.filter(isPlanLab), ...list.filter((e) => !isPlanLab(e))];

const isAddedEndpoint = (s: ProviderState): boolean => s.way.startsWith('custom.') && s.way !== 'custom.endpoint';

export function plan(states: ReadonlyMap<string, ProviderState>, filter: Filter, query: string): Plan {
  const q = query.trim();
  const flat = q !== '' || filter !== 'all';
  const pool: Entry[] = q ? searchEntries(q) : flat ? [...listed('default'), ...listed('more')] : [];
  const offered = (e: Entry, w: Way): boolean => w.offered_when === 'linux_macos' ? states.has(w.id) : w.offered_when !== 'signin_unused' || !e.ways.some((x) => x.kind === 'signin' && x.offered_when === 'always' && states.get(x.id)?.status === 'connected');
  const rowsOf = (e: Entry): Row[] => e.ways.filter((w) => !w.hidden && offered(e, w)).map((w) => ({ entry: e, way: w, state: states.get(w.id) ?? null })).filter((r) => matchesFilter(filter, r.way, r.state));
  const blocks = (list: readonly Entry[], bucket: Block[]): void => {
    for (const e of list) {
      let rows = rowsOf(e);
      if (!rows.length && e.group !== 'custom') continue;
      if (e.group === 'local') {
        rows = rows.filter((r) => r.state?.status !== 'found_local');
        if (!rows.length) continue;
        const last = bucket[bucket.length - 1];
        if (last?.id === 'group-local') { last.rows.push(...rows); continue; }
        bucket.push({ id: 'group-local', head: groups().find((g) => g.id === 'local')?.label ?? 'On this computer', rows });
      } else if (e.group === 'custom') {
        const added = [...states.values()].filter(isAddedEndpoint).filter((s) => (filter === 'all' || filter === 'custom' || (filter === 'connected' && s.status === 'connected')) && (!q || (s.way + ' ' + (s.base_url ?? '')).toLowerCase().includes(q.toLowerCase())));
        if (!rows.length && !added.length) continue;
        bucket.push({ id: 'group-custom', head: groups().find((g) => g.id === 'custom')?.label ?? 'Your own endpoint', rows, endpoints: added });
      } else { const info = infoOf(rows); bucket.push({ id: e.id, head: e.label, rows, entry: e.id, ...(info ? { info } : {}) }); }
    }
  };
  const main: Block[] = [];
  const more: Block[] = [];
  if (flat) blocks(plansFirst(pool), main);
  else { blocks(plansFirst(listed('default')), main); blocks(listed('more'), more); }
  const found: Row[] = [];
  if (filter === 'all' || filter === 'local') {
    const qq = q.toLowerCase();
    for (const e of entries()) {
      if (e.group !== 'local') continue;
      if (qq && !searchEntries(q).some((x) => x.id === e.id)) continue;
      for (const w of e.ways) {
        const st = states.get(w.id) ?? null;
        if (!w.hidden && st?.status === 'found_local') found.push({ entry: e, way: w, state: st });
      }
    }
  }
  return { found, main, more, flat, empty: !found.length && !main.length && !more.length };
}

const button = (a: Action, way: string, label: string, calm = false): string => {
  const brand = a.do === 'signin' ? brandOf(way) : null;
  if (brand) return signinButton({ brand, size: 28, variant: 'tint', attrs: { 'data-do': a.do, 'data-way': way } });
  return plainButton(calm ? { ...a, primary: false } : a, way, label);
};
const plainButton = (a: Action, way: string, label: string): string => kit.html.button({
  label: a.label, size: 28, variant: a.primary ? 'primary' : a.ghost ? 'ghost' : 'tint',
  attrs: { 'data-do': a.do, 'data-way': way, 'aria-label': `${a.label}, ${label}` }
});
const word = (state: ProviderState | null | undefined): string => kit.html.statusWord({ text: statusWord(state), tone: failed(state) ? 'red' : state?.status === 'connected' ? 'ok' : state?.status === 'error' ? 'owe' : 'neutral', attrs: { 'data-status': state?.status ?? 'unread' } });
export const withCode = (text: string): string => text.split('`').map((part, i) => (i % 2 ? kit.html.inlineChip({ kind: 'code', text: part }) : esc(part))).join('');
const acts = (lead: string, buttons: string): string => '<span class="hx-set__acts">' + lead + (buttons ? kit.html.actions({ buttonsHTML: buttons }) : '') + '</span>';
const installLine = (hint: InstallHint): string => `<p class="k7-page__note" data-install>In ${esc(hint.shell)}: <span class="k7-mono">${esc(hint.command)}</span></p>`;

export function rowOpts(r: Row, canSignin: (w: Way) => boolean, calm = false): RowOpts {
  const actions = actionsFor(r.way, r.state, canSignin(r.way));
  const control = acts(r.way.kind === 'custom' ? '' : word(r.state), actions.map((a) => button(a, r.way.id, r.way.label, calm)).join(''));
  const sub = hintOf(r.way, r.state);
  return { label: r.way.label, ...(sub ? { subHTML: withCode(sub) } : {}), control, attrs: { 'data-row-way': r.way.id } };
}
const rowNotes = (r: Row): string => (r.state?.install ? installLine(r.state.install) : '');
function endpointRow(s: ProviderState, calm = false): RowOpts {
  const slug = s.way.slice('custom.'.length);
  const sub = [s.base_url, s.detail].filter(Boolean).join(' ');
  return { label: slug, ...(sub ? { sub } : {}), control: acts(word(s), button({ do: 'remove', label: 'Remove', ghost: true }, s.way, slug, calm)), attrs: { 'data-row-way': s.way } };
}
export const blockHtml = (b: Block, canSignin: (w: Way) => boolean, calm = false): string =>
  kit.section(b.head, kit.html.card({ variant: 'settings', rows: [...b.rows.map((r) => rowOpts(r, canSignin, calm)), ...(b.endpoints ?? []).map((e) => endpointRow(e, calm))], attrs: { 'data-block': b.id } }) + b.rows.map(rowNotes).join(''),
    { strong: true, ...(b.entry && labMark(b.entry) ? { leadHTML: labMark(b.entry, { size: 18 }) } : {}), ...(b.info ? { info: b.info } : {}) });
export const rowHtml = (r: Row, canSignin: (w: Way) => boolean, calm = false): string => kit.html.card({ variant: 'settings', rows: [rowOpts(r, canSignin, calm)] }) + rowNotes(r);

export function planHtml(p: Plan, canSignin: (w: Way) => boolean, tailOpen: boolean): string {
  if (p.empty) return '<p class="k7-page__note" role="status" data-prov-none>No provider matches.</p>';
  const out: string[] = [];
  if (p.found.length) out.push(blockHtml({ id: 'found', head: 'Found on this computer', rows: p.found }, canSignin));
  out.push(...p.main.map((b) => blockHtml(b, canSignin)));
  if (p.more.length) {
    const n = p.more.reduce((c, b) => c + b.rows.length, 0);
    out.push('<div class="hx-set__more">' + kit.html.button({ label: `More providers (${String(n)})`, size: 28, variant: 'ghost', attrs: { id: 'hx-prov-more', 'aria-expanded': String(tailOpen), 'aria-controls': 'hx-prov-tail' } }) + '</div>');
    out.push(`<div id="hx-prov-tail" class="hx-set__part"${tailOpen ? '' : ' hidden'}>${p.more.map((b) => blockHtml(b, canSignin)).join('')}</div>`);
  }
  return out.join('');
}

const message = (e: unknown): string => (e instanceof Error ? e.message : 'That did not work');
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

const sink = (h: FlowHandlers): FormsSource => ({
  submit: h.submit, cancel: h.cancel, signin: () => Promise.reject(new Error('There is nothing to sign in to here.')),
  can: { signin: false, upload: false, folder: false }, pickerItems: () => [], pickFolder: () => Promise.resolve(null)
});

export interface ProvidersView { refresh: (opts?: { probe?: boolean }) => Promise<void>; destroy: () => void; ready: Promise<void> }

export function mountProviders(host: HTMLElement, deps: ProvidersDeps): ProvidersView {
  const { bridge } = deps;
  const settle = deps.settle ?? 700;
  const openPage = deps.open ?? (async (url: string): Promise<void> => { await commands.openExternal(url); });
  const copyText = deps.copy ?? ((text: string): Promise<void> => navigator.clipboard.writeText(text));
  let filter: Filter = 'all';
  let query = '';
  let tailOpen = false;
  let states = new Map<string, ProviderState>();
  let readError = '';
  let probeError = '';
  let flowOpen = false;
  let abort: () => void = () => undefined;
  let card: { destroy: () => void } | null = null;

  host.innerHTML = (deps.layout?.bare ? '' : kit.html.sectionHead({ title: deps.layout?.title ?? 'Providers', attrs: { id: 'hx-set-providers-h' } })) +
    '<div class="hx-set__bar" data-prov-bar' + (deps.layout?.bare ? ' hidden' : '') + '>' +
    kit.html.field({ id: 'hx-prov-q', kind: 'search', ariaLabel: 'Search providers', placeholder: 'Search providers' }) +
    '<span class="hx-set__chips" role="group" aria-label="Show providers">' + FILTERS.map((f) => kit.html.chip({ label: f.label, value: f.value, chosen: f.value === 'all' })).join('') + '</span></div>' +
    '<p class="k7-page__note" role="status" data-prov-status></p><div class="hx-set__part" data-prov-body></div><div data-prov-flow hidden></div>';
  kit.wire(host);
  const bar = host.querySelector<HTMLElement>('[data-prov-bar]') as HTMLElement;
  const body = host.querySelector<HTMLElement>('[data-prov-body]') as HTMLElement;
  const flow = host.querySelector<HTMLElement>('[data-prov-flow]') as HTMLElement;
  const status = host.querySelector<HTMLElement>('[data-prov-status]') as HTMLElement;

  const signinMount = (w: Way): SigninMount | null => {
    if (w.id === 'openai.signin' && deps.chatgpt) {
      const bridge2 = deps.chatgpt;
      return (h, done) => mountChatgptSignin(h, bridge2, { onSignedIn: done });
    }
    return deps.signinCards?.[w.id] ?? SIGNIN_CARDS.get(w.id) ?? null;
  };
  const canSignin = (w: Way): boolean => (w.signin?.flow === 'cli' ? !!deps.login : signinMount(w) !== null);

  const say = (): void => {
    status.textContent = [readError && `Not read: ${readError}`, probeError && `Could not look for runtimes on this computer: ${probeError}`].filter(Boolean).join(' ');
  };
  const draw = (): void => {
    deps.onStates?.(states);
    if (readError && !states.size) { body.innerHTML = ''; say(); return; }
    body.innerHTML = (deps.layout?.planHtml ?? planHtml)(plan(states, filter, query), canSignin, tailOpen);
    kit.wire(body);
    say();
  };

  const read = async (probe: boolean): Promise<void> => {
    const [list, local] = await Promise.allSettled([bridge.list(), probe ? bridge.probe() : Promise.resolve(null)]);
    if (list.status === 'fulfilled') { readError = ''; states = new Map(list.value.map((s) => [s.way, s])); } else { readError = message(list.reason); states = new Map(); }
    if (local.status === 'fulfilled') { probeError = ''; for (const s of local.value ?? []) states.set(s.way, s); } else probeError = message(local.reason);
    draw();
  };

  const closeFlow = (): void => {
    abort(); abort = () => undefined;
    card?.destroy(); card = null;
    useFormsHost(null);
    flowOpen = false;
    flow.hidden = true; flow.replaceChildren();
    bar.hidden = !!deps.layout?.bare; body.hidden = false;
  };
  const back = (): void => { closeFlow(); void read(false); };
  const show = (...kids: Node[]): void => {
    flowOpen = true;
    bar.hidden = true; body.hidden = true; flow.hidden = false;
    const backBtn = kit.button({ label: deps.layout?.back ?? 'Back to providers', size: 28, variant: 'ghost' });
    backBtn.addEventListener('click', back);
    flow.replaceChildren(el('div', { class: 'hx-set__flow' }, ...kids, backBtn));
  };
  const later = (fn: () => void): void => { window.setTimeout(() => { if (flowOpen) fn(); }, settle); };
  const cardOf = (spec: FormSpec, handlers: FlowHandlers): HTMLElement => {
    useFormsHost(sink(handlers));
    const c = hostCard('form', spec as unknown as Record<string, unknown>, { size: 'inline' });
    queueMicrotask(() => { focusForm(c); });
    return c;
  };
  const flowUi: FlowUi = { card: cardOf, show, back, later, notify: deps.notify };

  const keyFlow = (r: Row, changing: boolean): void => {
    show(cardOf(keyForm(r.entry, r.way, changing), {
      async submit(_id, outcome) {
        const key = outcome.secrets['key'] ?? '';
        let st: ProviderState;
        try { st = await bridge.setKey(r.way.id, key); } catch (e) { throw new Error(message(e)); }
        if (st.code === 'hx.provider.key_rejected') throw new Error(st.detail ?? 'The provider did not accept that key.');
        if (st.detail) deps.notify(st.detail);
        later(back);
      },
      cancel() { back(); return Promise.resolve(); }
    }));
  };
  const removeFlow = (way: string, label: string, what: string): void => {
    const spec: FormSpec = {
      id: 'provider.remove.' + way, kind: 'choice', title: `Remove ${label}?`, origin: { kind: 'host' }, defer: false,
      why: what, schema: { properties: {} }, submit: { label: 'Remove', hold: true }, cancel: { label: 'Keep it' }, receipt: `Removed ${label}`
    };
    show(cardOf(spec, {
      async submit() { try { await bridge.remove(way); } catch (e) { throw new Error(message(e)); } later(back); },
      cancel() { back(); return Promise.resolve(); }
    }));
  };
  const signinFlow = (w: Way): void => {
    const mount = signinMount(w);
    if (!mount) return;
    const hostEl = el('div', { class: 'hx-set__flow' }, el('p', { class: 'hx-set__lead' }, w.label));
    show(hostEl);
    card = mount(hostEl, () => { later(back); });
  };
  const claudeSignin = (btn: HTMLButtonElement, w: Way): void => {
    const login = deps.login;
    const id = w.signin?.login ?? 'claude-code';
    if (!login) return;
    btn.disabled = true;
    deps.notify('Finish signing in to Claude in your browser.');
    login(id).then((r) => {
      if (!r.ok) deps.notify(r.timed_out ? 'The Claude sign-in took too long.' : 'The Claude sign-in did not finish.');
      return read(false);
    }, (e: unknown) => { deps.notify(message(e)); btn.disabled = false; });
  };
  const useLocal = async (r: Row): Promise<void> => {
    try {
      const use = await useLocalRuntime(bridge, r.way, r.state?.base_url ?? r.way.base_url?.default ?? '');
      deps.notify(localUseNote(r.entry, use));
    } catch (e) { deps.notify(message(e)); }
    await read(false);
  };

  const rowFor = (way: string): Row | null => {
    for (const e of entries()) { const w = e.ways.find((x) => x.id === way); if (w) return { entry: e, way: w, state: states.get(way) ?? null }; }
    return null;
  };
  body.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!t) return;
    if (t.id === 'hx-prov-more') { tailOpen = !tailOpen; t.setAttribute('aria-expanded', String(tailOpen)); body.querySelector<HTMLElement>('#hx-prov-tail')?.toggleAttribute('hidden', !tailOpen); return; }
    const act = t.dataset['do'] as Do | undefined;
    const wayId = t.dataset['way'] ?? '';
    if (!act) return;
    const r = rowFor(wayId);
    switch (act) {
      case 'key': if (r) keyFlow(r, r.state?.status !== 'needs_key'); break;
      case 'endpoint': abort = startEndpointFlow(flowUi, bridge).abort; break;
      case 'signin': case 'continue': if (r?.way.signin?.flow === 'cli') claudeSignin(t, r.way); else if (r) signinFlow(r.way); break;
      case 'signout': bridge.signOut(wayId).then(() => read(false), (e: unknown) => { deps.notify(message(e)); }); break;
      case 'recheck': void read(true); break;
      case 'check': t.disabled = true; bridge.checkKey(wayId).then((st) => { if (st.status === 'saved' && st.detail) deps.notify(st.detail); }, (e: unknown) => { deps.notify(message(e)); }).finally(() => { void read(false); }); break;
      case 'copy': {
        const hint = r?.state?.install;
        if (hint) copyText(hint.command).then(() => { deps.notify(`Copied: run it in ${hint.shell}, then Check again`); }, () => { deps.notify('Copy is blocked here.'); });
        break;
      }
      case 'guide': { const hint = r?.state?.install; if (hint) openPage(hint.page).catch((e: unknown) => { deps.notify(message(e)); }); break; }
      case 'use': if (r) void useLocal(r); break;
      case 'remove': {
        if (r) removeFlow(wayId, r.way.label, 'Its key is removed from this computer.');
        else removeFlow(wayId, wayId.slice('custom.'.length), 'The endpoint and its key are removed.');
        break;
      }
    }
  });
  host.querySelector<HTMLInputElement>('#hx-prov-q')?.addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; draw(); });
  bar.addEventListener('ui:change', (e) => {
    const c = (e.target as Element).closest<HTMLElement>('[data-kit~="Chip"]'); if (!c) return;
    e.preventDefault();
    filter = (c.dataset['value'] ?? 'all') as Filter;
    for (const x of bar.querySelectorAll<HTMLElement>('[data-kit~="Chip"]')) { const on = x === c; x.setAttribute('aria-pressed', String(on)); x.toggleAttribute('data-chosen', on); }
    draw();
  });

  const ready = read(true);
  return {
    ready,
    refresh: async (o) => { if (flowOpen) return; await read(o?.probe ?? false); },
    destroy: () => { closeFlow(); }
  };
}

