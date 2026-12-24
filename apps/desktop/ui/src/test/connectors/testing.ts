import { mountConnectors } from '../../host/connectors';
import type { ConnectorInfo, ConnectorInstall, ConnectorRequest, ConnectorReview, ConnectorsBridge } from '../../host/connectors-bridge';

export const info = (o: Partial<ConnectorInfo> = {}): ConnectorInfo => ({ name: 'fakemcp', transport: 'stdio', url: null, command: 'python3', args: ['server.py'], env: [], auth: null, oauth_tokens_present: null, enabled: true, plugin: null, status: 'connected', tools: 2, needs_auth: false, secrets: [], ...o });
export const tick = (n = 3): Promise<void> => new Promise((r) => { let i = 0; const go = (): void => { if (++i >= n) r(); else setTimeout(go, 0); }; setTimeout(go, 0); });
export const SECRET = 'fc-live-SECRET-0123456789';

const reviewFor = (name: string, secretField?: string): ConnectorReview => ({
  name, plan_hash: 'h-' + name,
  form: {
    form_id: 'connector.review', kind: 'connector', title: 'Install ' + name, body: 'You asked for it.', sensitive: !!secretField, origin: 'host',
    schema: { type: 'object', properties: secretField ? { [secretField]: { type: 'string', title: 'API key', 'x-secret': true, 'x-secret-ref': 'secret://connector.' + name + '/' + secretField } } : {}, required: secretField ? [secretField] : [] },
    submit: { label: 'Install', hold: true }, cancel: { label: 'Not now' },
    diff: [{ key: 'mcp_servers.' + name + '.command', from: null, to: 'npx' }], contents: [['Command', 'npx'], ['Reaches', 'api.example.com'], ['Version', 'Not pinned']], pinned: 'foo@1.2.3', effect: 'Adds it through Hermes.'
  }
} as unknown as ConnectorReview);

export const installed = (o: Partial<ConnectorInstall> = {}): ConnectorInstall => ({ name: 'acme', steps: [{ id: 'add', title: 'Added', state: 'done', detail: 'as acme, with boopis\'s connectors', code: null }], test: { ok: true, tools: [{ name: 'echo', description: '' }], error: null, prompts: 0, resources: 0, oauth_needed: false, signin_needed: false }, signin_needed: false, restarted: false, notes: ['New sessions use it.'], ...o }) as unknown as ConnectorInstall;

export interface Fake extends ConnectorsBridge { calls: string[]; servers: ConnectorInfo[]; installs: { request: ConnectorRequest; hash: string; secrets: Record<string, string>; restart: string | undefined }[]; reviews: ConnectorRequest[]; failReview: string | null; failInstall: string | null; report: ConnectorInstall }
export function fake(servers: ConnectorInfo[] = []): Fake {
  const f: Fake = {
    calls: [], servers, installs: [], reviews: [], failReview: null, failInstall: null, report: installed(),
    catalog: () => Promise.resolve([{ id: 'firecrawl', name: 'Firecrawl', publisher: 'Firecrawl', description: 'Scrape the web.', license: 'MIT', verified: '2026-11-19', variants: [
      { id: 'local', label: 'Local', summary: 'Runs on your machine.', reaches: 'Only this computer (127.0.0.1)', pinned: 'firecrawl-mcp@3.40.0', default: true },
      { id: 'hosted', label: 'Hosted', summary: 'Firecrawl runs it.', reaches: 'mcp.firecrawl.dev', pinned: null, default: false }] }]),
    inputs: (source, connector, variant) => { f.calls.push(`inputs:${source}:${connector ?? ''}:${variant ?? ''}`); return Promise.resolve({ form_id: 'connector.' + source, kind: 'connector', title: 'Add a connector by ' + source, body: 'Inputs.', sensitive: false, origin: 'host', schema: { type: 'object', properties: { name: { type: 'string', title: 'Name' }, url: { type: 'string', title: 'URL' } }, required: ['name'] }, submit: { label: 'Review', hold: false }, cancel: { label: 'Not now' }, diff: [], contents: [], pinned: null, effect: null } as never); },
    review: (request) => { f.reviews.push(request); return f.failReview ? Promise.reject(new Error(f.failReview)) : Promise.resolve(reviewFor(request.values['name'] ?? 'x', request.values['name'] === 'keyed' ? 'key' : undefined)); },
    install: (request, hash, secrets, restart) => { f.installs.push({ request, hash, secrets: { ...secrets }, restart }); return f.failInstall ? Promise.reject(new Error(f.failInstall)) : Promise.resolve(f.report); },
    list: () => { f.calls.push('list'); return Promise.resolve(f.servers); },
    test: (name) => { f.calls.push('test:' + name); return Promise.resolve({ ok: true, tools: [{ name: 'echo', description: '' }, { name: 'ping', description: '' }], error: null, prompts: 0, resources: 0, oauth_needed: false, signin_needed: false } as never); },
    setEnabled: (name, on) => { f.calls.push(`enable:${name}:${String(on)}`); return Promise.resolve(null); },
    remove: (name, del) => { f.calls.push(`remove:${name}:${String(del)}`); return Promise.resolve({ name, deleted_credentials: [], kept_credentials: [], notes: ['Open sessions keep their tools.'] } as never); },
    signin: (name) => { f.calls.push('signin:' + name); return Promise.resolve({ name, stored: "Hermes's own token store", tools: [], test: null } as never); },
    cancelSignin: (name) => { f.calls.push('cancel:' + name); return Promise.resolve(); },
    login: () => Promise.reject(new Error('not used'))
  };
  return f;
}
export async function mount(f: Fake): Promise<{ panel: HTMLElement; notices: string[] }> {
  const panel = document.createElement('div');
  document.body.append(panel);
  const notices: string[] = [];
  await mountConnectors(panel, { bridge: f, notify: (t) => { notices.push(t); }, settle: 0 });
  return { panel, notices };
}
export const inMore = (root: Element, sel: string): HTMLElement | null => {
  const m = /^\[data-conn-(?:test|remove)="([^"]+)"\]$/.exec(sel);
  if (!m) return null;
  root.querySelector<HTMLElement>('[data-conn-more="' + (m[1] ?? '') + '"]')?.click();
  return document.querySelector<HTMLElement>(sel);
};
export const click = (root: Element, sel: string): void => { const b = root.querySelector<HTMLElement>(sel) ?? inMore(root, sel); if (!b) throw new Error('no ' + sel); b.click(); };
