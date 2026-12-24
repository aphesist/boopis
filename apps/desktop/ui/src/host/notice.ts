import { kit } from '@boopis/ui';
import { copyText } from '@boopis/ui';
import { commands } from './bindings';
import { keepDetail } from './errors';
import { windowBar } from './window-controls';
import type { WindowControls } from './window-controls';

export interface EngineFacts { missing: boolean; command: string | null }

export interface NoticeOptions {
  mount?: HTMLElement;
  windowControls?: WindowControls;
  retry?: () => void;
  diagnose?: () => Promise<EngineFacts>;
}

async function hostFacts(): Promise<EngineFacts> {
  const s = await commands.hermesStatus(null);
  if (s.installed) return { missing: false, command: null };
  return { missing: true, command: (await commands.hermesInstall(true)).command };
}

export const ENGINE_MISSING = 'No engine was found on this computer.';
export const ENGINE_UNREACHED = 'boopis could not reach its engine';

export function showStartupFailure(err: unknown, opts: NoticeOptions = {}): HTMLElement {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const message = err instanceof Error ? err.message : String(err);
  if (code || message) keepDetail(code || 'hx.startup', message);
  const root = document.createElement('div');
  root.className = 'hx-notice';
  const light = document.documentElement.getAttribute('data-hx-scheme') === 'light' || (document.querySelector('#hx-app[data-theme]') ?? document.body).getAttribute('data-theme') === 'light';
  kit.applyTheme(root, { theme: light ? 'light' : 'dark' });
  const bar = windowBar(opts.windowControls);
  const body = document.createElement('div');
  body.className = 'hx-notice__body';
  const retry = (): void => { (opts.retry ?? (() => { location.reload(); }))(); };
  const draw = (facts: EngineFacts): void => {
    body.innerHTML = kit.html.systemLine({ variant: 'error', icon: 'close', text: facts.missing ? ENGINE_MISSING : ENGINE_UNREACHED, action: facts.missing ? 'Check again' : 'Retry', attrs: { role: 'alert' } }) +
      (facts.missing && facts.command ? kit.html.well({ kind: 'terminal', text: facts.command }) + kit.html.button({ label: 'Copy', variant: 'ghost', size: 28, icon: 'copy', attrs: { 'data-copy-install': '' } }) : '');
    kit.wire(body);
    body.querySelector<HTMLButtonElement>('[data-line]')?.addEventListener('click', retry);
    body.querySelector('[data-copy-install]')?.addEventListener('click', () => { if (facts.command) void copyText(facts.command); });
  };
  let drawn = false;
  const first = (f: EngineFacts): void => { if (drawn) return; drawn = true; clearTimeout(late); draw(f); };
  const late = setTimeout(() => { first({ missing: false, command: null }); }, 800);
  (opts.diagnose ?? hostFacts)().then(first, () => { first({ missing: false, command: null }); });
  root.append(bar.node, body);
  (opts.mount ?? document.body).append(root);
  return root;
}
