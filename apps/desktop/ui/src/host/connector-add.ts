/* Adding one connector, the one way (docs/CONNECTORS.md): its inputs, the review of exactly what will be added (the `connector` card),
   then the install. Settings › Connectors and the first run's store row both run it; each says where its cards go. */
import { card as hostCard, connectorKey, kit, namesList } from '@boopis/ui';
import '../modules/cards';
import { useFormsHost } from '../modules/cards/forms-host';
import { focusForm } from '../modules/cards/form';
import { readFirst } from '../modules/cards/review';
import type { FormOutcome, FormSpec, FormsSource } from '../data';
import type { AddConnector, ConnectorEnd, ConnectorInstalled, ConnectorSteps } from '../data/places';
import { ENGINE_REFUSED, keepDetail, sentenceFor } from './errors';
import { connectorSigninForm, fromConnectorForm } from './forms';
import type { ConnectorFormIn } from './forms';
import type { ConnectorInstall, ConnectorRequest, ConnectorRestart, ConnectorSource, ConnectorTest, ConnectorsBridge } from './connectors-bridge';

export interface Handlers {
  submit(formId: string, outcome: FormOutcome): Promise<void>;
  cancel(formId: string): Promise<void>;
  signin?: (formId: string, field: string) => Promise<void>;
  cancelSignin?: (formId: string, field: string) => Promise<void>;
}
const sink = (h: Handlers): FormsSource => ({
  submit: h.submit, cancel: h.cancel,
  signin: h.signin ?? (() => Promise.reject(new Error('There is nothing to sign in to here.'))),
  ...(h.cancelSignin ? { cancelSignin: h.cancelSignin } : {}),
  can: { signin: !!h.signin, upload: false, folder: false }, pickerItems: () => [], pickFolder: () => Promise.resolve(null)
});
/** a form of the card family, answered by `handlers` (the one forms host while it shows) */
export function formCard(spec: FormSpec, handlers: Handlers): HTMLElement {
  useFormsHost(sink(handlers));
  const c = hostCard('form', spec as unknown as Record<string, unknown>, { size: 'inline' });
  queueMicrotask(() => { if (spec.review) readFirst(c); else focusForm(c); });
  return c;
}
export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || 'That did not work';
/** the values a form gave, as the strings a request carries */
export function textValues(values: Readonly<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null) out[k] = Array.isArray(v) ? v.map(String).join('\n') : String(v);
  return out;
}
/** how an add ended: installed (with what the host did, and where its result may be drawn, under the review), or put down */
export type AddEnd = { kind: 'installed'; report: ConnectorInstall; request: ConnectorRequest; into: HTMLElement } | { kind: 'cancelled' };
export const didNotConnect = (t: ConnectorTest | null | undefined): t is ConnectorTest => !!t && !t.ok && !t.signin_needed;
export const failedTest = (r: Pick<ConnectorInstall, 'test' | 'signin_needed'>): boolean => !r.signin_needed && didNotConnect(r.test);
type Install = (request: ConnectorRequest, planHash: string, secrets: Readonly<Record<string, string>>, restart?: ConnectorRestart) => Promise<ConnectorInstall>;
/** run the add (`show` puts its cards, `settle` lets a receipt show): `o.install` where it goes, `o.answered` the receipt the review folds to
    once held (`o.held` sets its word), the install running after. Rejects with a sentence when a form cannot be had or that install fails */
export async function addConnector(br: ConnectorsBridge, source: ConnectorSource, entry: { id: string; variant: string } | undefined, show: (...kids: Node[]) => void, settle: number,
  o: { install?: Install; answered?: string; held?: (word: (w: string) => void) => void } = {}): Promise<AddEnd> {
  const install = o.install ?? br.install;
  show(working('Getting the form'));   /* every wait on the host shows: the kit's status line under what waits */
  const form = await br.inputs(source, entry?.id, entry?.variant).catch((e: unknown) => { show(); throw new Error(message(e)); });
  const later = (fn: () => void): void => { window.setTimeout(fn, settle); };
  const model = fromConnectorForm(form as ConnectorFormIn);
  const request = (values: Readonly<Record<string, unknown>>): ConnectorRequest => ({ source, values: { ...textValues(values), ...(entry ? { connector: entry.id, variant: entry.variant } : {}) } });
  return new Promise<AddEnd>((done, fail) => {
    const cancel = (): Promise<void> => { done({ kind: 'cancelled' }); return Promise.resolve(); };
    const first = formCard({ ...model.spec, receipt: 'Checked, and the review is next.' }, {
      async submit(_id, outcome) {
        show(first, working('Checking what it adds'));   /* its Review is busy (the form's own state) and the card says it works */
        let review;
        try { review = await br.review(request(outcome.values)); } catch (e) { show(first); throw new Error(message(e)); }
        const asked = request(outcome.values), reviewed = fromConnectorForm(review.form as ConnectorFormIn);
        later(() => {
          const into = document.createElement('div');
          into.setAttribute('style', 'display:grid;gap:var(--sp-3)'); into.setAttribute('aria-live', 'polite');
          const card: HTMLElement & { data?: Record<string, unknown>; state?: string; update?(p: Record<string, unknown>): void } = formCard({ ...reviewed.spec, name: review.name, receipt: o.answered ?? 'You chose to add ' + review.name }, {
            submit(_i, held) {
              const choice = held.values['restart'];
              const job = install(asked, review.plan_hash, held.secrets, choice === 'now' || choice === 'when_idle' ? choice : undefined);
              const word = (w: string): void => { if (card.data) card.data['doneWord'] = w; if (card.state === 'done') card.update?.({ doneWord: w }); };
              /* answered now: it folds to what was chosen, its word the asker's (the row's), else the status line under it while it installs */
              if (o.held) o.held(word); else { word('adding'); show(card, working('Installing'), into); }
              const over = (w: string): void => { if (!o.held) { word(w); show(card, into); } };
              job.then((report) => { later(() => { over(failedTest(report) ? 'not connected' : 'added'); done({ kind: 'installed', report, request: asked, into }); }); }, (e: unknown) => { over('not added'); fail(new Error(message(e))); });
              return Promise.resolve();
            },
            cancel
          });
          show(card, into);
        });
      },
      cancel
    });
    show(first);
  });
}
/** the row's word while the add waits for its bots, and the folded review's: "adds once kai is made" */
export const waitsWord = (names: readonly string[]): string => 'adds once ' + namesList(names) + (names.length > 1 ? ' are' : ' is') + ' made';
/** the kit's status line for a wait on the host: it works, in its words */
function working(phrase: string): HTMLElement {
  const box = document.createElement('div');
  box.innerHTML = kit.html.statusLine({ kind: 'system', phrase, working: true, attrs: { 'data-add-wait': '' } });
  return box.firstElementChild as HTMLElement;
}

/** the first run's store row (OnboardingSource.addConnector): the collection's entry by its id, its one way or the one chosen, the same add,
    installed for each bot it is for once they are made, its sign-in where it needs one, then the test; the cards go where the chat shows them */
export function connectorAdder(bridgeFor: (profile: string | null) => ConnectorsBridge, settle = 700): AddConnector {
  return async (id, steps) => { try { return await add(id, steps); } finally { useFormsHost(null); } };   /* the forms host goes back to the app's */
  async function add(id: string, steps: ConnectorSteps): Promise<ConnectorEnd> {
    const main = bridgeFor(null), entry = (await main.catalog().catch((e: unknown) => { throw new Error(message(e)); })).find((c) => c.id === id);
    if (!entry || !entry.variants.length) throw new Error('It is not in boopis\'s collection any more.');
    const ways = entry.variants.filter((v) => !v.missing);
    if (!ways.length) throw new Error(`Install ${namesList(installs(entry.variants.flatMap((v) => (v.missing ? [v.missing] : []))))} first.`);
    const variant = ways.length === 1 ? ways[0]?.id ?? null
      : await steps.choose(ways.map((v) => ({ label: v.label, value: v.id, desc: `${v.summary} Reaches: ${v.reaches}.` })));
    if (!variant) return { state: 'cancelled' };
    steps.start?.();
    /* the review is the request's alone (the same plan for every profile); what it shows goes to each bot once it is made */
    const got = new Map<string, ConnectorInstall>();
    let to: readonly string[] = [], word: (w: string) => void = () => undefined;
    const install: Install = async (request, hash, secrets, restart) => {
      to = await steps.ready(); steps.start?.(); word('adding');
      for (const t of to) got.set(t, await bridgeFor(t).install(request, hash, secrets, restart));
      return [...got.values()].pop() as ConnectorInstall;
    };
    /* the review from the first bot's own profile: the host names whose connectors it goes to */
    const names = steps.names(), end = await addConnector(bridgeFor(names[0] ?? null), 'catalog', { id, variant }, steps.show, settle, { install, answered: 'You chose to add ' + entry.name + ' for ' + namesList(names), held: (set) => { word = set; set(waitsWord(names)); } });
    if (end.kind === 'cancelled') return { state: 'cancelled' };
    const name = end.report.name, owed = [...got].filter(([, r]) => r.signin_needed).map(([t]) => t);
    if (owed.length && !await signIn(name, owed, steps, bridgeFor)) return { state: 'added', signin: true };
    return tested(name, to.map((t) => [t, owed.includes(t) ? null : got.get(t)?.test ?? null]), bridgeFor);
  }
}
type Bridges = (profile: string | null) => ConnectorsBridge;
/** the sign-in card for `name`, signed in for each bot of `to`: false when it was put off */
function signIn(name: string, to: readonly string[], steps: ConnectorSteps, bridgeFor: Bridges): Promise<boolean> {
  return new Promise((done) => {
    steps.show(formCard(connectorSigninForm(name, name, name).spec, {
      submit: () => Promise.resolve(), cancel: () => { done(false); return Promise.resolve(); },
      signin: async () => { for (const t of to) await bridgeFor(t).signin(name); done(true); },
      cancelSignin: async () => { for (const t of to) await bridgeFor(t).cancelSignin(name); }
    }));
  });
}
const COMES_WITH: Readonly<Record<string, string>> = { npx: 'Node.js', npm: 'Node.js', node: 'Node.js', uvx: 'uv', docker: 'Docker', podman: 'Podman', python3: 'Python', python: 'Python' };
export const installs = (needs: readonly string[]): string[] => [...new Set(needs.map((n) => COMES_WITH[n] ?? n))];
/** why a connection test failed, in the one sentence the row and Settings › Connectors show: the programs it needs, else its code's
    catalog sentence; null without a code it knows (the engine's own words stay in its `error`, for Diagnostics) */
function testReason(t: Pick<ConnectorTest, 'code' | 'needs'> | null | undefined): string | null {
  const code = t?.code, said = code ? sentenceFor(code) : null;
  if (!code || said === sentenceFor(ENGINE_REFUSED)) return null;
  return code === 'hx.connectors.program_missing' && t.needs?.length ? `Install ${namesList(installs(t.needs))}, then test it again.` : said;
}
export const NOT_CONNECTED = 'It did not connect.';
/** why a connector that was added does not work: the test's reason, else that it did not connect (the engine's words to Diagnostics) */
export function notConnected(t: ConnectorTest | null | undefined): string {
  const why = testReason(t);
  if (t?.error) keepDetail('hx.connectors.failed', t.error);
  return why ?? NOT_CONNECTED;
}
/** the connector `name` as the bots `tests` name have it, each by its own test (run here where the install did not run one; `off`: switched on again, which tests it first) */
async function tested(name: string, tests: ReadonlyArray<readonly [string, ConnectorTest | null, off?: boolean]>, bridgeFor: Bridges): Promise<ConnectorEnd> {
  const all = await Promise.all(tests.map(async ([t, done, off]) => [t, done ?? await (off ? bridgeFor(t).setEnabled(name, true) : bridgeFor(t).test(name)).catch(() => null)] as const));
  if (all.some(([, t]) => t?.signin_needed)) return { state: 'added', signin: true };
  const bad = all.filter(([, t]) => !t?.ok), t = bad[0]?.[1];
  return !bad.length ? { state: 'added' } : testReason(t) ? { state: 'added', broken: notConnected(t) } : { state: 'added', broken: notConnected(t), unsure: true };
}
/** the collection's connector `id` as the bots of `to` have it now (one key, as the Connectors page matches): null while one lacks it; else
    how it connects, by the state Settings shows or the test it runs (`again`: tested anew, or signed in for each bot that owes it first) */
export function connectorState(bridgeFor: Bridges): ConnectorInstalled {
  return async (id, to, again) => {
    if (!to.length) return null;
    const entry = (await bridgeFor(null).catalog()).find((c) => c.id === id);
    const keys = new Set([id, entry?.id, entry?.name].flatMap((k) => (k ? [connectorKey(k)] : [])));
    const rows = await Promise.all(to.map(async (t) => [t, (await bridgeFor(t).list()).find((c) => keys.has(connectorKey(c.name)))] as const));
    if (rows.some(([, c]) => !c)) return null;
    const owes = rows.filter(([, c]) => c?.auth === 'oauth' && (c.needs_auth || c.oauth_tokens_present === false));
    if (again === 'signin') for (const [t, c] of owes) await bridgeFor(t).signin(c?.name ?? id);
    else if (owes.length) return { signin: true };
    else if (!again && rows.some(([, c]) => !c?.enabled)) return { broken: 'It is off.', unsure: true };
    const { signin, broken, unsure } = await tested(rows[0]?.[1]?.name ?? id, rows.map(([t, c]) => [t, !again && c?.status === 'connected' ? { ok: true, tools: [], oauth_needed: false, signin_needed: false } : null, !c?.enabled]), bridgeFor);
    if (signin) return { signin };
    return broken ? { broken, ...(unsure ? { unsure } : {}) } : {};
  };
}
