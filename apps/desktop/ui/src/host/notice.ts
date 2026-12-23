/* What the person sees when the app cannot start: one sentence about what happened and the one thing to do, never an internal code
   or the engine's own words (W2-04; they are kept for Settings > General > Diagnostics, `keepDetail`). It covers the whole window,
   title bar included, so like first run it carries the window's own title bar (its controls and a drag area: the window is
   undecorated, and without them a failed start left no way to move, shrink or close it). Board S36's compact line, the kit's
   SystemLine (error). Where the engine is not on this computer the line is "No engine was found on this computer." with the install
   command and Copy under it and "Check again", as first run says it; anywhere else "boopis could not reach its engine" and Retry.
   The sidebar and the rest of the shell are not drawn: they are the engine's own lists, and the shell cannot start without it.
   `notice.css` places it. */
import { kit } from '@boopis/ui';
import { copyText } from '@boopis/ui';
import { commands } from './bindings';
import { keepDetail } from './errors';
import { windowBar } from './window-controls';
import type { WindowControls } from './window-controls';

/** what the host knows about the engine: whether it is on this computer, and the command that puts it there */
export interface EngineFacts { missing: boolean; command: string | null }

export interface NoticeOptions {
  /** where the layer goes; the page's body when absent */
  mount?: HTMLElement;
  /** the window's controls for the layer's title bar; the page's own controller when absent */
  windowControls?: WindowControls;
  /** what Retry does; reloading the page (the start runs again) when absent */
  retry?: () => void;
  /** whether the engine is missing, and the command that installs it; the host's answer when absent (nothing is run) */
  diagnose?: () => Promise<EngineFacts>;
}

/** the host's answer: no engine found is "missing", with the documented command (the host only reports it; nothing runs) */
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
  /* the code and the engine's words go where a report reads them, not on the page */
  if (code || message) keepDetail(code || 'hx.startup', message);
  const root = document.createElement('div');
  root.className = 'hx-notice';
  /* a v7 root of its own (it covers the window outside the app's), in the scheme of the theme */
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
  /* the line is drawn once the host has said whether the engine is there (a moment), so it is never drawn twice: where the host does
     not answer in time it is the one line and Retry */
  let drawn = false;
  const first = (f: EngineFacts): void => { if (drawn) return; drawn = true; clearTimeout(late); draw(f); };
  const late = setTimeout(() => { first({ missing: false, command: null }); }, 800);
  (opts.diagnose ?? hostFacts)().then(first, () => { first({ missing: false, command: null }); });
  root.append(bar.node, body);
  (opts.mount ?? document.body).append(root);
  /* the alert says it at once; Retry is the first stop (Tab), not focused: a ring at mount would stand outside the Notice's corner */
  return root;
}
