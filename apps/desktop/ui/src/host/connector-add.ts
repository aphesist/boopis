/* Adding one connector, the one way (docs/CONNECTORS.md): its inputs, the review of exactly what will be added (the `connector` card),
   then the install. Settings › Connectors and the first run's store row both run it; each says where its cards go. */
import { card as hostCard, connectorKey } from '@boopis/ui';
import '../modules/cards';
import { useFormsHost } from '../modules/cards/forms-host';
import { focusForm } from '../modules/cards/form';
import type { FormOutcome, FormSpec, FormsSource } from '../data';
import type { AddConnector, ConnectorEnd, ConnectorInstalled, ConnectorSteps } from '../data/places';
import { ENGINE_REFUSED, sentenceFor } from './errors';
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
  queueMicrotask(() => { focusForm(c); });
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
type Install = (request: ConnectorRequest, planHash: string, secrets: Readonly<Record<string, string>>, restart?: ConnectorRestart) => Promise<ConnectorInstall>;
/** run the add (`show` puts its cards, `settle` lets a receipt show): `o.install` where it goes, `o.effect` the review's word for it, `o.answered`
    the receipt the review folds to once held, the install running after. Rejects with a sentence when a form cannot be had or that install fails */
export async function addConnector(br: ConnectorsBridge, source: ConnectorSource, entry: { id: string; variant: string } | undefined, show: (...kids: Node[]) => void, settle: number,
  o: { install?: Install; effect?: string; answered?: string } = {}): Promise<AddEnd> {
  const install = o.install ?? br.install;
  const form = await br.inputs(source, entry?.id, entry?.variant).catch((e: unknown) => { throw new Error(message(e)); });
  const later = (fn: () => void): void => { window.setTimeout(fn, settle); };
  const model = fromConnectorForm(form as ConnectorFormIn);
  const request = (values: Readonly<Record<string, unknown>>): ConnectorRequest => ({ source, values: { ...textValues(values), ...(entry ? { connector: entry.id, variant: entry.variant } : {}) } });
  return new Promise<AddEnd>((done, fail) => {
    const cancel = (): Promise<void> => { done({ kind: 'cancelled' }); return Promise.resolve(); };
    show(formCard({ ...model.spec, receipt: 'Checked, and the review is next.' }, {
      async submit(_id, outcome) {
        let review;
        try { review = await br.review(request(outcome.values)); } catch (e) { throw new Error(message(e)); }
        const asked = request(outcome.values), reviewed = fromConnectorForm(review.form as ConnectorFormIn);
        later(() => {
          const into = document.createElement('div');
          into.setAttribute('style', 'display:grid;gap:var(--sp-3)'); into.setAttribute('aria-live', 'polite');
          show(formCard({ ...reviewed.spec, name: review.name, ...(o.effect ? { effect: o.effect } : {}), ...(o.answered ? { receipt: o.answered } : {}) }, {
            async submit(_i, held) {
              const choice = held.values['restart'];
              const job = install(asked, review.plan_hash, held.secrets, choice === 'now' || choice === 'when_idle' ? choice : undefined);
              const end = (report: ConnectorInstall): void => { later(() => { done({ kind: 'installed', report, request: asked, into }); }); };
              if (o.answered) { job.then(end, (e: unknown) => { fail(new Error(message(e))); }); return; }   /* answered now: the install goes on after */
              try { end(await job); } catch (e) { throw new Error(message(e)); }
            },
            cancel
          }), into);
        });
      },
      cancel
    }));
  });
}

/** the first run's store row (OnboardingSource.addConnector): the collection's entry by its id, its one way or the one chosen, the same add,
    installed for each bot it is for once they are made, its sign-in where it needs one, then the test; the cards go where the chat shows them */
export function connectorAdder(bridgeFor: (profile: string | null) => ConnectorsBridge, settle = 700): AddConnector {
  return async (id, steps) => { try { return await add(id, steps); } finally { useFormsHost(null); } };   /* the forms host goes back to the app's */
  async function add(id: string, steps: ConnectorSteps): Promise<ConnectorEnd> {
    const main = bridgeFor(null), entry = (await main.catalog().catch((e: unknown) => { throw new Error(message(e)); })).find((c) => c.id === id);
    if (!entry || !entry.variants.length) throw new Error('It is not in boopis\'s collection any more.');
    const variant = entry.variants.length === 1 ? entry.variants[0]?.id ?? null
      : await steps.choose(entry.variants.map((v) => ({ label: v.label, value: v.id, desc: `${v.summary} Reaches: ${v.reaches}.` })));
    if (!variant) return { state: 'cancelled' };
    steps.start?.();
    /* the review is the request's alone (the same plan for every profile); what it shows goes to each bot once it is made */
    const got = new Map<string, ConnectorInstall>();
    let to: readonly string[] = [];
    const install: Install = async (request, hash, secrets, restart) => {
      to = await steps.ready(); steps.start?.();
      for (const t of to) got.set(t, await bridgeFor(t).install(request, hash, secrets, restart));
      return [...got.values()].pop() as ConnectorInstall;
    };
    const names = steps.names(), whose = names.join(' and ') + '’s';
    const end = await addConnector(main, 'catalog', { id, variant }, steps.show, settle, { install,
      effect: 'Adds it to ' + whose + ' connectors, then tests the connection.',
      answered: 'You chose to add ' + entry.name + ' for ' + names.join(' and ') });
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
/** what a failed connection test says, by its catalog code (the programs it needs named first), the one sentence the row and Settings ›
    Connectors show; null without a code it knows (the engine's own words stay in its `error`, for Diagnostics) */
export function testReason(t: Pick<ConnectorTest, 'code' | 'needs'> | null | undefined): string | null {
  const code = t?.code, said = code ? sentenceFor(code) : null;
  if (!code || said === sentenceFor(ENGINE_REFUSED)) return null;
  const needs = code === 'hx.connectors.program_missing' && t.needs?.length ? 'It needs ' + t.needs.join(' and ') + '. ' : '';
  return needs + said;
}
/** why a connector that was added does not work, and what the person can do: the test's catalog sentence, else where to test it again */
function notConnected(t: ConnectorTest | null | undefined, to: readonly string[]): string {
  return testReason(t) ?? 'It did not connect.' + ' Test it again or remove it in Settings, Connectors, for ' + to.join(' and ') + '.';
}
/** the connector `name` as the bots `tests` name have it, each by its own test (run here where the install did not run one) */
async function tested(name: string, tests: ReadonlyArray<readonly [string, ConnectorTest | null]>, bridgeFor: Bridges): Promise<ConnectorEnd> {
  const all = await Promise.all(tests.map(async ([t, done]) => [t, done ?? await bridgeFor(t).test(name).catch(() => null)] as const));
  if (all.some(([, t]) => t?.signin_needed)) return { state: 'added', signin: true };
  const bad = all.filter(([, t]) => !t?.ok);
  return bad.length ? { state: 'added', broken: notConnected(bad[0]?.[1], bad.map(([t]) => t)) } : { state: 'added' };
}
/** the collection's connector `id` as the bots of `to` have it now (by one key, as the Connectors page matches): null while one lacks it;
    else how it connects, by the state Settings shows or, where that is not settled, the test Settings runs */
export function connectorState(bridgeFor: Bridges): ConnectorInstalled {
  return async (id, to) => {
    if (!to.length) return null;
    const entry = (await bridgeFor(null).catalog()).find((c) => c.id === id);
    const keys = new Set([id, entry?.id, entry?.name].flatMap((k) => (k ? [connectorKey(k)] : [])));
    const rows = await Promise.all(to.map(async (t) => [t, (await bridgeFor(t).list()).find((c) => keys.has(connectorKey(c.name)))] as const));
    if (rows.some(([, c]) => !c)) return null;
    const signin = rows.some(([, c]) => c?.auth === 'oauth' && (c.needs_auth || c.oauth_tokens_present === false));
    if (signin) return { signin: true };
    const { broken } = await tested(rows[0]?.[1]?.name ?? id, rows.map(([t, c]) => [t, c?.status === 'connected' ? { ok: true, tools: [], oauth_needed: false, signin_needed: false } : null]), bridgeFor);
    return broken ? { broken } : {};
  };
}
