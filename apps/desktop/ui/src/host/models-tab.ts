import { kit, modelMark } from '@boopis/ui';
import { esc } from '../core/dom';
import type { RowOpts } from '@boopis/ui';
import { changeModels } from './change-models';
import { currentPlan } from './free-tier';
import type { PlanView } from './free-tier';
import { mountPlan } from './plan-view';
import { loadModelsView, setHeavy } from './setup-bridge';
import type { ModelsView } from './setup-bridge';
import { tauriChatgptBridge } from './chatgpt-signin';
import { mountProviders } from './providers-view';
import type { ProvidersView } from './providers-view';
import './signin-cards';
import { tauriProvidersBridge } from './providers-bridge';
import type { ProvidersBridge } from './providers-bridge';
import type { ChatgptBridge } from './chatgpt-signin';
import type { ConnectorLogin } from './bindings';

export interface ModelsDeps {
  plan: () => Promise<PlanView | null>;
  ladder: () => Promise<ModelsView>;
  change: () => Promise<unknown>;
  closeSettings: () => void;
  notify: (text: string) => void;
  chatgpt?: ChatgptBridge;
  setHeavy?: (id: string, on: boolean) => Promise<unknown>;
  login?: (provider: string) => Promise<ConnectorLogin>;
  providers?: ProvidersBridge;
}
export const realModelsDeps = (closeSettings: () => void): ModelsDeps => ({
  plan: currentPlan, ladder: loadModelsView, change: () => changeModels(), closeSettings, notify: (t) => { kit.notify(t); },
  chatgpt: tauriChatgptBridge(), setHeavy, providers: tauriProvidersBridge(),
  login: async (provider) => (await import('./connectors-bridge')).tauriConnectorsBridge().login(provider)
});

const tierRule = (view: ModelsView, t: { name: string; model: string }): string => {
  const g = view.governed.tiers.find((c) => c.name === t.name && c.model === t.model);
  if (g?.frontier === false) return `${t.name}, not used in governed mode`;
  return g?.heavy ? `${t.name}, heavy, your choice` : t.name;
};

export function heavyRows(view: ModelsView): RowOpts[] {
  return view.heavy.filter((c) => c.applies).map((c) => ({
    label: c.label,
    sub: c.blocked && !c.on ? c.blocked : c.reason,
    control: kit.html.switch({ id: `hx-heavy-${c.id}`, checked: c.on, disabled: !c.on && c.blocked !== null, label: c.label })
  }));
}

const value = (text: string): string => '<span class="k7-row__value">' + esc(text) + '</span>';
const button = (label: string, id: string): string => kit.html.button({ label, size: 28, variant: 'tint', attrs: { id } });

export function governedRows(view: ModelsView | { error: string }): RowOpts[] {
  if ('error' in view) return [{ label: 'Governed mode', sub: view.error }];
  const g = view.governed;
  const status: RowOpts = g.available
    ? { label: 'Status', ...(view.state === 'set' ? {} : { sub: 'Runs Opus on your Anthropic key.' }), value: 'Available' }
    : {
      label: 'Status',
      sub: g.why ?? 'Needs one of the allowed models above.',
      control: value('Unavailable') + button('Change models', 'hx-governed-change')
    };
  return [
    { label: 'Allowed models', sub: 'Governed sessions run only on these.' },
    ...g.allowed.map((name): RowOpts => ({ label: name, ...(g.heavy.includes(name) ? { sub: 'Only when you turn it on.' } : {}), value: 'or later' })),
    status,
    ...heavyRows(view)
  ];
}

export function ladderRows(view: ModelsView | { error: string }): RowOpts[] {
  if ('error' in view) return [{ label: 'Tiers', sub: view.error }];
  if (view.state === 'set') {
    return [
      { label: 'Tiers', sub: 'Cheapest first, climbing when a gate fails.' },
      ...view.tiers.map((t, i): RowOpts => ({ label: modelMark.called(t.model) || t.model, value: tierRule(view, t), attrs: { 'data-tier': String(i), ...(i === 0 ? { 'aria-current': 'step' } : {}) } }))
    ];
  }
  if (view.state === 'default') return [{ label: 'Tiers', sub: 'The built-in ladder: Opus.' }];
  return [{ label: 'Tiers', sub: 'The saved ladder can’t be shown.' }];
}

const section = (panel: HTMLElement, id: string): HTMLElement => {
  const el = document.createElement('div');
  el.className = 'hx-set__part';
  el.setAttribute('data-models-part', id);
  panel.append(el);
  return el;
};
const card = (title: string, rows: readonly RowOpts[], attrs: Record<string, string> = {}): string => kit.section(title, kit.html.card({ variant: 'settings', rows, attrs }));
const fill = (el: HTMLElement, html: string): void => { el.innerHTML = html; kit.wire(el); };

export async function mountModels(panel: HTMLElement, deps: ModelsDeps): Promise<{ refresh: () => Promise<void> }> {
  const plan = await mountPlan(panel, deps.plan);
  const governed = section(panel, 'governed');
  const ladder = section(panel, 'ladder');
  const providersEl = document.createElement('section');
  providersEl.setAttribute('aria-labelledby', 'hx-set-providers-h');
  providersEl.className = 'hx-set__part';
  panel.append(providersEl);
  const change = section(panel, 'change');
  fill(change, card('Change', [{
    label: 'Models', sub: 'Nothing changes until you answer.',
    control: button('Change models', 'hx-models-change')
  }]));
  const askAgain = (): void => {
    void deps.change().then(() => { deps.closeSettings(); }).catch((e: unknown) => { deps.notify(e instanceof Error ? e.message : 'That did not work'); });
  };
  change.querySelector('#hx-models-change')?.addEventListener('click', askAgain);
  let providers: ProvidersView | null = null;
  if (deps.providers) {
    providers = mountProviders(providersEl, {
      bridge: deps.providers, notify: deps.notify,
      ...(deps.login ? { login: deps.login } : {}), ...(deps.chatgpt ? { chatgpt: deps.chatgpt } : {})
    });
  } else {
    fill(providersEl, kit.section('Providers', kit.html.card({ variant: 'settings', rows: [{ label: 'Providers', sub: 'The host is not connected.' }] })).replace('<h3 ', '<h3 id="hx-set-providers-h" '));
  }
  const drawAll = async (): Promise<void> => {
    let view: ModelsView | { error: string };
    try { view = await deps.ladder(); } catch (e) { view = { error: e instanceof Error ? e.message : 'unknown error' }; }
    fill(governed, card('Governed mode', governedRows(view), { 'data-part': 'governed' }));
    fill(ladder, card('Model ladder', ladderRows(view), { 'data-part': 'ladder', 'aria-label': 'Model ladder' }));
    governed.querySelector('#hx-governed-change')?.addEventListener('click', askAgain);
    for (const sw of governed.querySelectorAll<HTMLButtonElement>('[id^="hx-heavy-"]')) {
      const id = sw.id.slice('hx-heavy-'.length);
      if (!deps.setHeavy) { sw.disabled = true; continue; }
      sw.addEventListener('ui:change', (e) => {
        const on = !!(e as CustomEvent<{ value: boolean }>).detail.value;
        deps.setHeavy?.(id, on).then(() => drawAll(), (err: unknown) => { deps.notify(err instanceof Error ? err.message : 'That did not work'); return drawAll(); });
      });
    }
  };
  await drawAll();
  return { refresh: async () => { await Promise.all([plan.refresh(), drawAll(), providers?.refresh({ probe: true })]); } };
}
