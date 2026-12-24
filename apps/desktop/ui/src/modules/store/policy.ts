import { kit } from '@boopis/ui';
import type { ProjectPolicy, StoreProvider } from '../../data';
import { errorText } from './model';

export const POLICY_LABEL = 'No engine plugins and no plugin hooks';
export function policyHint(p: ProjectPolicy): string {
  if (p.unreadable) return 'Saved choices were damaged, choose for this project.';
  return 'Plugins and hooks run outside the sandbox.';
}

export const choiceHTML = (): string => kit.html.actions({ buttonsHTML: kit.html.button({ label: 'Keep them off', size: 28, attrs: { 'data-policy-choice': 'off' } }) + kit.html.button({ label: 'Allow them', size: 28, variant: 'ghost', attrs: { 'data-policy-choice': 'allow' } }) });
export const choiceOf = (e: Event): boolean | null => {
  const picked = (e.target as Element).closest<HTMLElement>('[data-policy-choice]')?.dataset['policyChoice'];
  return picked ? picked === 'off' : null;
};

const seen = new Map<string, ProjectPolicy>();

export function projectSwitch(store: Pick<StoreProvider, 'projectPolicy' | 'setProjectPolicy'>, project: string, say: (text: string) => void): HTMLElement {
  const host = document.createElement('div');
  host.dataset['storePolicy'] = project;
  const draw = (p: ProjectPolicy | null, problem?: string): void => {
    host.innerHTML = kit.html.card({ variant: 'settings', rows: [{ label: POLICY_LABEL, sub: p ? policyHint(p) : (problem ?? 'Reading this project’s setting.'), ...(p ? { control: p.unreadable ? choiceHTML() : kit.html.switch({ checked: p.effective, label: POLICY_LABEL, attrs: { 'data-store-policy-switch': '' } }) } : {}) }] });
    kit.wire(host);
    const sw = host.querySelector<HTMLElement>('[data-store-policy-switch]');
    const choose = (want: boolean): void => {
      store.setProjectPolicy(project, want).then((n) => { seen.set(project, n); draw(n); say(want ? 'Plugins and hooks are off for this project.' : 'Plugins and hooks may run here once approved.'); }).catch((err: unknown) => { sw?.setAttribute('aria-checked', String(!want)); say(errorText(err)); });
    };
    sw?.addEventListener('ui:change', (e) => { choose(!!(e as CustomEvent<{ value: boolean }>).detail.value); });
    host.querySelectorAll('[data-policy-choice]').forEach((b) => { b.addEventListener('click', (e) => { choose(choiceOf(e) === true); }); });
  };
  draw(seen.get(project) ?? null);
  store.projectPolicy(project).then((p) => { seen.set(project, p); draw(p); }).catch((e: unknown) => { draw(null, errorText(e)); });
  return host;
}
