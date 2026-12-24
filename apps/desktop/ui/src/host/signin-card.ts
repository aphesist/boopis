import { kit, signinButton } from '@boopis/ui';
import type { SigninBrand } from '@boopis/ui';
import { commands, events } from './bindings';
import type { ProviderState, SigninCode } from './bindings';
import { asHostError } from './bridge';

export interface SigninPage {
  url: string;
  code: string;
  expiresAt: number | null;
}

export interface SigninEnd {
  outcome: string;
  message: string;
}

export interface SigninBridge {
  waiting(): Promise<SigninPage | null>;
  start(): Promise<SigninPage>;
  cancel(): Promise<void>;
  onEnd(cb: (e: SigninEnd) => void): Promise<() => void>;
  open(url: string): Promise<void>;
  copy(text: string): Promise<void>;
}

export interface SigninCopy {
  provider: string;
  brand?: SigninBrand;
  button: string;
  starting: string;
  hostOpens?: boolean;
  site: string;
  done: string;
  gave: string;
}

export interface SigninOptions {
  label?: string;
  onSignedIn?: () => void;
  now?: () => number;
}

export const pageText = (url: string): string => url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/$/, '');

export const safetyLine = (copy: Pick<SigninCopy, 'site'>): string => `Only sign in on ${copy.site}.`;
export function onSite(copy: Pick<SigninCopy, 'site'>, page: SigninPage): boolean {
  try { const u = new URL(page.url); return u.protocol === 'https:' && u.hostname === copy.site; } catch { return false; }
}
export const offSite = (copy: Pick<SigninCopy, 'site'>): string => `The sign-in page was not on ${copy.site} and was not opened.`;
export async function openOnSite(copy: Pick<SigninCopy, 'site'>, url: string, open: (url: string) => Promise<void>): Promise<boolean> {
  if (!onSite(copy, { url, code: '', expiresAt: null })) return false;
  await open(url);
  return true;
}

export const minutesLeft = (expiresAt: number | null, now: number = Date.now()): number | null =>
  expiresAt === null ? null : Math.max(1, Math.ceil((expiresAt - now) / 60000));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}
function button(text: string, variant: 'primary' | 'ghost' | '', onClick: () => void, attrs: Partial<Record<string, string>> = {}): HTMLButtonElement {
  const { disabled, ...rest } = attrs;
  const b = kit.button({ label: text, variant: variant || 'secondary', size: 32, ...(disabled != null ? { disabled: true } : {}), attrs: rest }) as HTMLButtonElement;
  b.addEventListener('click', (e) => { e.preventDefault(); onClick(); });
  return b;
}

function brandButton(brand: SigninBrand, disabled: boolean): HTMLButtonElement {
  const t = document.createElement('template');
  t.innerHTML = signinButton({ brand, disabled, attrs: { 'data-act': 'start' } });
  return kit.wire(t.content.firstElementChild as HTMLButtonElement);
}

export function mountSigninCard(host: HTMLElement, bridge: SigninBridge, copy: SigninCopy, opts: SigninOptions = {}): { destroy: () => void } {
  const root = el('div', { class: 'hx-signin', 'data-signin': copy.provider, style: 'display:grid;gap:var(--sp-3);justify-items:start' });
  host.append(root);
  let waiting = false;
  let stop: (() => void) | null = null;
  let gone = false;

  const draw = (...kids: Node[]): void => { root.replaceChildren(...kids); };
  const idle = (note: string, alert: boolean): void => {
    waiting = false;
    const kids: Node[] = [];
    if (note) kids.push(el('p', { role: alert ? 'alert' : 'status', style: 'margin:0;color:' + (alert ? 'var(--red-text)' : 'var(--text-dim)') }, note));
    if (copy.brand && !note) {
      const b = brandButton(copy.brand, false);
      b.addEventListener('click', (e) => { e.preventDefault(); void begin(); });
      kids.push(b);
    } else kids.push(button(note ? 'Try again' : (opts.label ?? copy.button), 'primary', () => { void begin(); }, { 'data-act': 'start' }));
    draw(...kids);
  };
  const showPage = (page: SigninPage): void => {
    if (!onSite(copy, page)) { void bridge.cancel().catch(() => undefined); idle(offSite(copy), true); return; }
    waiting = true;
    const kids: Node[] = [
      el('p', { role: 'status', style: 'margin:0', 'data-waiting': '' }, 'Finish signing in in your browser.'),
      kit.wire(el('div', { class: 'k7-acts' },
        button('Open the page again', 'primary', () => { void bridge.open(page.url); }, { 'data-act': 'open' }),
        button('Cancel', 'ghost', () => { void bridge.cancel(); }, { 'data-act': 'cancel' })))
    ];
    if (page.code !== '') {
      const copied = el('span', { role: 'status', style: 'color:var(--text-dim);font:var(--fs-2xs)/1.45 var(--sans)' });
      kids.push(el('div', { style: 'display:flex;flex-wrap:wrap;gap:var(--sp-3);align-items:center' },
        el('output', { 'aria-label': 'One-time code', 'data-code': '', style: 'font:600 var(--fs-xl)/var(--lh-tight) var(--mono);user-select:all' }, page.code),
        button('Copy code', 'ghost', () => {
          bridge.copy(page.code).then(() => { copied.textContent = 'Copied'; }, () => { copied.textContent = 'Copy is blocked here'; });
        }, { 'data-act': 'copy' }),
        copied));
    }
    kids.push(el('p', { style: 'margin:0;color:var(--text-dim);font-size:var(--fs-xs)', 'data-safety': '' }, safetyLine(copy)));
    draw(...kids);
  };
  const ended = (e: SigninEnd): void => {
    if (gone || !waiting) return;
    if (e.outcome === 'signed_in') {
      waiting = false;
      draw(el('p', { role: 'status', style: 'margin:0', 'data-done': '' }, copy.done));
      opts.onSignedIn?.();
      return;
    }
    idle(e.message || 'The sign-in did not finish.', e.outcome !== 'cancelled');
  };
  const begin = async (): Promise<void> => {
    if (copy.brand) draw(brandButton(copy.brand, true));
    else draw(button(copy.starting, 'primary', () => undefined, { disabled: '', 'data-act': 'start' }));
    try {
      stop ??= await bridge.onEnd(ended).catch(() => null);
      const page = await bridge.start();
      if (gone) return;
      if (!copy.hostOpens && onSite(copy, page)) void bridge.open(page.url).catch(() => undefined);
      showPage(page);
    } catch (e) {
      idle(e instanceof Error ? e.message : copy.gave, true);
    }
  };
  idle('', false);
  void bridge.waiting().then(async (page) => {
    if (gone || !page) return;
    stop ??= await bridge.onEnd(ended).catch(() => null);
    showPage(page);
  }).catch(() => undefined);
  return {
    destroy: () => {
      gone = true;
      stop?.();
      root.remove();
    }
  };
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export const pageOf = (c: { verification_url: string; user_code: string; expires_at: number | null }): SigninPage => ({ url: c.verification_url, code: c.user_code, expiresAt: c.expires_at });

export function providerSigninBridge(way: string): SigninBridge & { signOut(): Promise<ProviderState> } {
  return {
    waiting: async () => {
      const s = await call(commands.providerSigninStatus(way));
      return s.status === 'signing_in' && s.signin ? pageOf(s.signin as SigninCode) : null;
    },
    start: async () => pageOf(await call(commands.providerSigninStart(way, null))),
    cancel: async () => { await call(commands.providerSigninCancel(way)); },
    onEnd: (cb) => events.providerSigninEvent.listen((e) => { if (e.payload.way === way) cb({ outcome: e.payload.outcome, message: e.payload.message }); }),
    open: async (url) => { await call(commands.openExternal(url)); },
    copy: (text) => navigator.clipboard.writeText(text),
    signOut: () => call(commands.providerSignOut(way, null))
  };
}
