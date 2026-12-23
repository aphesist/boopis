import { kit } from '@boopis/ui';
import type { Form_Deserialize } from '../../host/bindings';
import { mountChatgptSignin } from '../../host/chatgpt-signin';
import { mountXaiSignin } from '../../host/xai-signin';
import type { SigninBridge } from '../../host/xai-signin';
import type { SetupSignins } from './setup';

export function formExtras(form: Form_Deserialize, deps: () => SetupSignins, next: () => void): { node: HTMLElement; destroy: () => void } | null {
  const links = form.links ?? [];
  if (!form.signin && links.length === 0) return null;
  const node = document.createElement('div');
  node.className = 'hx-fr__extras';
  node.dataset['formExtras'] = form.form_id;
  let destroy = (): void => undefined;
  const btn = (label: string, variant: 'primary' | 'ghost', on: () => void, extra: Record<string, string> = {}): HTMLButtonElement => {
    const b = kit.button({ label, variant, size: 32, attrs: extra }) as HTMLButtonElement;
    b.addEventListener('click', (e) => { e.preventDefault(); on(); });
    return b;
  };
  for (const [label, url] of links) node.append(btn(label, 'ghost', () => { void deps().open(url); }));
  const signin = form.signin;
  if (signin?.provider === 'chatgpt') destroy = mountChatgptSignin(node, deps().chatgpt, { label: signin.label, onSignedIn: next }).destroy;
  else if (signin?.provider === 'xai' && deps().xai) destroy = mountXaiSignin(node, deps().xai as SigninBridge, { label: signin.label, onSignedIn: next }).destroy;
  else if (signin) {
    const say = document.createElement('p'); say.setAttribute('role', 'status'); say.className = 'k7-type-s hx-fr__say';
    const out = document.createElement('pre'); out.className = 'k7-mono hx-fr__out'; out.hidden = true;
    const go = btn(signin.label, 'primary', () => {
      go.disabled = true; out.hidden = true;
      say.setAttribute('role', 'status');
      say.textContent = 'Finish signing in in your browser.';
      deps().login(signin.provider).then((r) => {
        if (r.ok) { say.textContent = 'Signed in.'; next(); return; }
        go.disabled = false;
        say.setAttribute('role', 'alert');
        say.textContent = r.timed_out ? 'The sign-in took too long.' : 'The sign-in did not finish.';
        if (r.output.length) { out.textContent = r.output.slice(-4).join('\n'); out.hidden = false; }
      }, (e: unknown) => { go.disabled = false; say.setAttribute('role', 'alert'); say.textContent = e instanceof Error ? e.message : 'The sign-in did not start.'; });
    }, { 'data-signin': signin.provider });
    node.append(go, say, out);
  }
  return { node, destroy };
}
