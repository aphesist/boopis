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
export function formCard(spec: FormSpec, handlers: Handlers): HTMLElement {
  useFormsHost(sink(handlers));
  const c = hostCard('form', spec as unknown as Record<string, unknown>, { size: 'inline' });
  queueMicrotask(() => { if (spec.review) readFirst(c); else focusForm(c); });
  return c;
}
export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || 'That did not work';
export function textValues(values: Readonly<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null) out[k] = Array.isArray(v) ? v.map(String).join('\n') : String(v);
  return out;
}
export type AddEnd = { kind: 'installed'; report: ConnectorInstall; request: ConnectorRequest; into: HTMLElement } | { kind: 'cancelled' };
export const didNotConnect = (t: ConnectorTest | null | undefined): t is ConnectorTest => !!t && !t.ok && !t.signin_needed;
export const failedTest = (r: Pick<ConnectorInstall, 'test' | 'signin_needed'>): boolean => !r.signin_needed && didNotConnect(r.test);
type Install = (request: ConnectorRequest, planHash: string, secrets: Readonly<Record<string, string>>, restart?: ConnectorRestart) => Promise<ConnectorInstall>;
export async function addConnector(br: ConnectorsBridge, source: ConnectorSource, entry: { id: string; variant: string } | undefined, show: (...kids: Node[]) => void, settle: number,
  o: { install?: Install; answered?: string; held?: (word: (w: string) => void) => void } = {}): Promise<AddEnd> {
  const install = o.install ?? br.install;
  show(working('Getting the form'));
  const form = await br.inputs(source, entry?.id, entry?.variant).catch((e: unknown) => { show(); throw new Error(message(e)); });
  const later = (fn: () => void): void => { window.setTimeout(fn, settle); };
  const model = fromConnectorForm(form as ConnectorFormIn);
  const request = (values: Readonly<Record<string, unknown>>): ConnectorRequest => ({ source, values: { ...textValues(values), ...(entry ? { connector: entry.id, variant: entry.variant } : {}) } });
  return new Promise<AddEnd>((done, fail) => {
    const cancel = (): Promise<void> => { done({ kind: 'cancelled' }); return Promise.resolve(); };
    const first = formCard({ ...model.spec, receipt: 'Checked, and the review is next.' }, {
      async submit(_id, outcome) {
        show(first, working('Checking what it adds'));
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
export const waitsWord = (names: readonly string[]): string => 'adds once ' + namesList(names) + (names.length > 1 ? ' are' : ' is') + ' made';
function working(phrase: string): HTMLElement {
  const box = document.createElement('div');
  box.innerHTML = kit.html.statusLine({ kind: 'system', phrase, working: true, attrs: { 'data-add-wait': '' } });
  return box.firstElementChild as HTMLElement;
}

export function connectorAdder(bridgeFor: (profile: string | null) => ConnectorsBridge, settle = 700): AddConnector {
  return async (id, steps) => { try { return await add(id, steps); } finally { useFormsHost(null); } };
  async function add(id: string, steps: ConnectorSteps): Promise<ConnectorEnd> {
    const main = bridgeFor(null), entry = (await main.catalog().catch((e: unknown) => { throw new Error(message(e)); })).find((c) => c.id === id);
    if (!entry || !entry.variants.length) throw new Error('It is not in boopis\'s collection any more.');
    const ways = entry.variants.filter((v) => !v.missing);
    if (!ways.length) throw new Error(`Install ${namesList(installs(entry.variants.flatMap((v) => (v.missing ? [v.missing] : []))))} first.`);
    const variant = ways.length === 1 ? ways[0]?.id ?? null
      : await steps.choose(ways.map((v) => ({ label: v.label, value: v.id, desc: `${v.summary} Reaches: ${v.reaches}.` })));
    if (!variant) return { state: 'cancelled' };
    steps.start?.();
    const got = new Map<string, ConnectorInstall>();
    let to: readonly string[] = [], word: (w: string) => void = () => undefined;
    const install: Install = async (request, hash, secrets, restart) => {
      to = await steps.ready(); steps.start?.(); word('adding');
      for (const t of to) got.set(t, await bridgeFor(t).install(request, hash, secrets, restart));
      return [...got.values()].pop() as ConnectorInstall;
    };
    const names = steps.names(), end = await addConnector(bridgeFor(names[0] ?? null), 'catalog', { id, variant }, steps.show, settle, { install, answered: 'You chose to add ' + entry.name + ' for ' + namesList(names), held: (set) => { word = set; set(waitsWord(names)); } });
    if (end.kind === 'cancelled') return { state: 'cancelled' };
    const name = end.report.name, owed = [...got].filter(([, r]) => r.signin_needed).map(([t]) => t);
    if (owed.length && !await signIn(name, owed, steps, bridgeFor)) return { state: 'added', signin: true };
    return tested(name, to.map((t) => [t, owed.includes(t) ? null : got.get(t)?.test ?? null]), bridgeFor);
  }
}
type Bridges = (profile: string | null) => ConnectorsBridge;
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
function testReason(t: Pick<ConnectorTest, 'code' | 'needs'> | null | undefined): string | null {
  const code = t?.code, said = code ? sentenceFor(code) : null;
  if (!code || said === sentenceFor(ENGINE_REFUSED)) return null;
  return code === 'hx.connectors.program_missing' && t.needs?.length ? `Install ${namesList(installs(t.needs))}, then test it again.` : said;
}
export const NOT_CONNECTED = 'It did not connect.';
export function notConnected(t: ConnectorTest | null | undefined): string {
  const why = testReason(t);
  if (t?.error) keepDetail('hx.connectors.failed', t.error);
  return why ?? NOT_CONNECTED;
}
async function tested(name: string, tests: ReadonlyArray<readonly [string, ConnectorTest | null, off?: boolean]>, bridgeFor: Bridges): Promise<ConnectorEnd> {
  const all = await Promise.all(tests.map(async ([t, done, off]) => [t, done ?? await (off ? bridgeFor(t).setEnabled(name, true) : bridgeFor(t).test(name)).catch(() => null)] as const));
  if (all.some(([, t]) => t?.signin_needed)) return { state: 'added', signin: true };
  const bad = all.filter(([, t]) => !t?.ok), t = bad[0]?.[1];
  return !bad.length ? { state: 'added' } : testReason(t) ? { state: 'added', broken: notConnected(t) } : { state: 'added', broken: notConnected(t), unsure: true };
}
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
