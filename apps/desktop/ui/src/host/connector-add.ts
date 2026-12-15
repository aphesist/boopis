/* Adding one connector, the one way (docs/CONNECTORS.md): its inputs, the review of exactly what will be added (the `connector` card),
   then the install. Settings › Connectors and the first run's store row both run it; each says where its cards go. */
import { card as hostCard } from '@boopis/ui';
import '../modules/cards';
import { useFormsHost } from '../modules/cards/forms-host';
import { focusForm } from '../modules/cards/form';
import type { FormOutcome, FormSpec, FormsSource } from '../data';
import type { ConnectorSteps } from '../data/places';
import { connectorSigninForm, fromConnectorForm } from './forms';
import type { ConnectorFormIn } from './forms';
import type { ConnectorInstall, ConnectorRequest, ConnectorSource, ConnectorsBridge } from './connectors-bridge';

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
/** run the add: `show` puts its cards where they go, `settle` is the pause that lets a card's receipt show before the next. Rejects with a
    sentence when its first form cannot be had */
export async function addConnector(br: ConnectorsBridge, source: ConnectorSource, entry: { id: string; variant: string } | undefined, show: (...kids: Node[]) => void, settle: number): Promise<AddEnd> {
  const form = await br.inputs(source, entry?.id, entry?.variant).catch((e: unknown) => { throw new Error(message(e)); });
  const later = (fn: () => void): void => { window.setTimeout(fn, settle); };
  const model = fromConnectorForm(form as ConnectorFormIn);
  const request = (values: Readonly<Record<string, unknown>>): ConnectorRequest => ({ source, values: { ...textValues(values), ...(entry ? { connector: entry.id, variant: entry.variant } : {}) } });
  return new Promise<AddEnd>((done) => {
    const cancel = (): Promise<void> => { done({ kind: 'cancelled' }); return Promise.resolve(); };
    show(formCard({ ...model.spec, receipt: 'Checked, and the review is next.' }, {
      async submit(_id, outcome) {
        let review;
        try { review = await br.review(request(outcome.values)); } catch (e) { throw new Error(message(e)); }
        const asked = request(outcome.values), reviewed = fromConnectorForm(review.form as ConnectorFormIn);
        later(() => {
          const into = document.createElement('div');
          into.setAttribute('style', 'display:grid;gap:var(--sp-3)'); into.setAttribute('aria-live', 'polite');
          show(formCard({ ...reviewed.spec, name: review.name }, {
            async submit(_i, o) {
              let report: ConnectorInstall;
              const choice = o.values['restart'];
              try { report = await br.install(asked, review.plan_hash, o.secrets, choice === 'now' || choice === 'when_idle' ? choice : undefined); } catch (e) { throw new Error(message(e)); }
              later(() => { done({ kind: 'installed', report, request: asked, into }); });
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
    then its sign-in where it needs one; the cards go where the chat shows them */
export function connectorAdder(br: ConnectorsBridge, settle = 700): (id: string, steps: ConnectorSteps) => Promise<{ state: 'added' | 'cancelled'; signin?: boolean }> {
  return async (id, steps) => { try { return await add(id, steps); } finally { useFormsHost(null); } };   /* the forms host goes back to the app's */
  async function add(id: string, steps: ConnectorSteps): Promise<{ state: 'added' | 'cancelled'; signin?: boolean }> {
    const entry = (await br.catalog().catch((e: unknown) => { throw new Error(message(e)); })).find((c) => c.id === id);
    if (!entry || !entry.variants.length) throw new Error('It is not in boopis\'s collection any more.');
    const variant = entry.variants.length === 1 ? entry.variants[0]?.id ?? null
      : await steps.choose(entry.variants.map((v) => ({ label: v.label, value: v.id, desc: `${v.summary} Reaches: ${v.reaches}.` })));
    if (!variant) return { state: 'cancelled' };
    steps.start?.();
    const end = await addConnector(br, 'catalog', { id, variant }, steps.show, settle);
    if (end.kind === 'cancelled') return { state: 'cancelled' };
    if (!end.report.signin_needed) return { state: 'added' };
    const name = end.report.name;
    return new Promise((done) => {
      steps.show(formCard(connectorSigninForm(name, name, name).spec, {
        submit: () => Promise.resolve(), cancel: () => { done({ state: 'added', signin: true }); return Promise.resolve(); },
        signin: async () => { await br.signin(name); done({ state: 'added' }); },
        cancelSignin: async () => { await br.cancelSignin(name); }
      }));
    });
  }
}
