import type { FormOutcome, FormSpec } from '../data';
import type { EndpointValues } from '../data/providers';
import { endpointForm } from './forms';
import type { EndpointRequest, EndpointTest, ProvidersBridge, ProviderState } from './providers-bridge';

export interface FlowHandlers {
  submit(formId: string, outcome: FormOutcome): Promise<void>;
  cancel(formId: string): Promise<void>;
}
export interface FlowUi {
  card(spec: FormSpec, handlers: FlowHandlers): HTMLElement;
  show(...kids: Node[]): void;
  back(): void;
  later(fn: () => void): void;
  notify(text: string): void;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const lines = (v: unknown): string[] => text(v).split('\n').map((l) => l.trim()).filter(Boolean);

export function testProblem(t: EndpointTest): string {
  switch (t.outcome) {
    case 'needs_key': return t.detail ?? 'The server asked for a key.';
    case 'not_a_model_server': return t.detail ?? 'Something answered at that address, but it is not a model server.';
    case 'unreachable': return t.detail ?? 'Nothing answered at that address.';
    default: return t.detail ?? 'The test did not finish.';
  }
}

export function chosenModels(values: Readonly<Record<string, unknown>>): string[] {
  const picks = Array.isArray(values['picks']) ? (values['picks'] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  return [...new Set([...picks, ...lines(values['extra_models'])])];
}

export interface EndpointFlowOptions {
  prefill?: Partial<EndpointValues>;
  saved?: (state: ProviderState) => void;
}

export function startEndpointFlow(view: FlowUi, bridge: ProvidersBridge, opts: EndpointFlowOptions = {}): { abort: () => void } {
  let key = '';
  const forget = (): void => { key = ''; };

  const stepSave = (typed: Partial<EndpointValues>, found: readonly string[]): void => {
    const model = endpointForm('save', { found, values: typed });
    view.show(view.card(model.spec, {
      async submit(_id, outcome) {
        const v = outcome.values;
        const request: EndpointRequest = {
          name: text(v['name']).trim(), base_url: text(v['base_url']).trim(), api_mode: (text(v['api_mode']) || 'chat_completions') as EndpointRequest['api_mode'],
          key: key || null, models: chosenModels(v), discover: v['discover'] !== false, context_length: null, request_timeout_s: null, use_model: null
        };
        let saved: ProviderState;
        try { saved = await bridge.addEndpoint(request); } catch (e) { forget(); throw new Error(e instanceof Error ? e.message : 'The endpoint was not saved.'); }
        forget();
        view.later(() => { view.notify(saved.status === 'error' ? (saved.detail ?? 'Saved, but it has a problem.') : 'Saved to your model list.'); opts.saved?.(saved); view.back(); });
      },
      cancel() { forget(); view.back(); return Promise.resolve(); }
    }));
  };

  const stepTest = (values?: Partial<EndpointValues>): void => {
    const model = endpointForm('test', { values: values ?? opts.prefill ?? {} });
    view.show(view.card(model.spec, {
      async submit(_id, outcome) {
        const v = outcome.values;
        const typed: Partial<EndpointValues> = { name: text(v['name']).trim(), base_url: text(v['base_url']).trim(), api_mode: (text(v['api_mode']) || 'chat_completions') as EndpointValues['api_mode'], discover: v['discover'] !== false };
        key = outcome.secrets['key'] ?? '';
        let t: EndpointTest;
        try { t = await bridge.testEndpoint({ base_url: typed.base_url ?? '', api_mode: typed.api_mode ?? 'chat_completions', key: key || null }); } catch (e) { forget(); throw new Error(e instanceof Error ? e.message : 'The test did not run.'); }
        if (t.outcome !== 'listed' && t.outcome !== 'empty') { forget(); throw new Error(testProblem(t)); }
        view.later(() => { stepSave(typed, t.outcome === 'listed' ? t.models : []); });
      },
      cancel() { forget(); view.back(); return Promise.resolve(); }
    }));
  };
  stepTest();
  return { abort: forget };
}
