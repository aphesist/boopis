// @vitest-environment jsdom
/* Settings > Connectors against a fake host: the list as Hermes reports it, switching, testing and removing, and the three forms of
   an install (inputs, review, sign-in) with what each sends. The fake records every call, so a test reads what reached the host. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../data';
import { createMockProvider } from '../data/mock-provider';
import { formsHost } from '../modules/cards/forms-host';
import { useFormsHost } from '../modules/cards/forms-host';
import { kit } from '@boopis/ui';
import { describeConnector, installLines, mountConnectors, textValues } from './connectors';
import { engineDetails } from './errors';
import type { ConnectorInfo, ConnectorInstall, ConnectorRequest, ConnectorReview, ConnectorsBridge } from './connectors-bridge';

const info = (o: Partial<ConnectorInfo> = {}): ConnectorInfo => ({ name: 'fakemcp', transport: 'stdio', url: null, command: 'python3', args: ['server.py'], env: [], auth: null, oauth_tokens_present: null, enabled: true, plugin: null, status: 'connected', tools: 2, needs_auth: false, secrets: [], ...o });
const tick = (n = 3): Promise<void> => new Promise((r) => { let i = 0; const go = (): void => { if (++i >= n) r(); else setTimeout(go, 0); }; setTimeout(go, 0); });
const SECRET = 'fc-live-SECRET-0123456789';

const reviewFor = (name: string, secretField?: string): ConnectorReview => ({
  name, plan_hash: 'h-' + name,
  form: {
    form_id: 'connector.review', kind: 'connector', title: 'Install ' + name, body: 'You asked for it.', sensitive: !!secretField, origin: 'host',
    schema: { type: 'object', properties: secretField ? { [secretField]: { type: 'string', title: 'API key', 'x-secret': true, 'x-secret-ref': 'secret://connector.' + name + '/' + secretField } } : {}, required: secretField ? [secretField] : [] },
    submit: { label: 'Install', hold: true }, cancel: { label: 'Not now' },
    diff: [{ key: 'mcp_servers.' + name + '.command', from: null, to: 'npx' }], contents: [['Command', 'npx'], ['Reaches', 'api.example.com'], ['Version', 'Not pinned']], pinned: 'foo@1.2.3', effect: 'Adds it through Hermes.'
  }
} as unknown as ConnectorReview);

const installed = (o: Partial<ConnectorInstall> = {}): ConnectorInstall => ({ name: 'acme', steps: [{ id: 'add', title: 'Added', state: 'done', detail: 'as acme, with boopis\'s connectors', code: null }], test: { ok: true, tools: [{ name: 'echo', description: '' }], error: null, prompts: 0, resources: 0, oauth_needed: false, signin_needed: false }, signin_needed: false, restarted: false, notes: ['New sessions use it.'], ...o }) as unknown as ConnectorInstall;

interface Fake extends ConnectorsBridge { calls: string[]; servers: ConnectorInfo[]; installs: { request: ConnectorRequest; hash: string; secrets: Record<string, string>; restart: string | undefined }[]; reviews: ConnectorRequest[]; failReview: string | null; failInstall: string | null; report: ConnectorInstall }
function fake(servers: ConnectorInfo[] = []): Fake {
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
async function mount(f: Fake): Promise<{ panel: HTMLElement; notices: string[] }> {
  const panel = document.createElement('div');
  document.body.append(panel);
  const notices: string[] = [];
  await mountConnectors(panel, { bridge: f, notify: (t) => { notices.push(t); }, settle: 0 });
  return { panel, notices };
}
/* Test and Remove are in a connector's More menu: a press on either opens it first */
const inMore = (root: Element, sel: string): HTMLElement | null => {
  const m = /^\[data-conn-(?:test|remove)="([^"]+)"\]$/.exec(sel);
  if (!m) return null;
  root.querySelector<HTMLElement>('[data-conn-more="' + (m[1] ?? '') + '"]')?.click();
  return document.querySelector<HTMLElement>(sel);
};
const click = (root: Element, sel: string): void => { const b = root.querySelector<HTMLElement>(sel) ?? inMore(root, sel); if (!b) throw new Error('no ' + sel); b.click(); };
function fill(root: Element, name: string, value: string): void {
  const input = root.querySelector<HTMLInputElement>(`[data-name="${name}"]`);
  if (!input) throw new Error('no field ' + name);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeAll(() => { setProvider(createMockProvider({ simulate: false })); });
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); document.body.replaceChildren(); useFormsHost(null); });

describe('how a connector reads in the list', () => {
  it('says on, off, needs sign-in, failed, or from a plugin, from what Hermes reported', () => {
    expect(describeConnector(info())).toMatchObject({ state: 'on', word: 'connected, 2 tools', canSignIn: false });
    expect(describeConnector(info({ tools: 1 })).word).toBe('connected, 1 tool');
    expect(describeConnector(info({ enabled: false }))).toMatchObject({ state: 'off', word: 'off' });
    expect(describeConnector(info({ url: 'https://mcp.x.dev/mcp', command: null, args: [], auth: 'oauth', oauth_tokens_present: false, status: 'configured' }))).toMatchObject({ state: 'sign in', word: 'needs sign-in', canSignIn: true });
    expect(describeConnector(info({ auth: 'oauth', needs_auth: true }))).toMatchObject({ state: 'sign in', canSignIn: true });
    expect(describeConnector(info({ auth: 'oauth', oauth_tokens_present: true })).canSignIn).toBe(false);
    expect(describeConnector(info({ status: 'failed' }))).toMatchObject({ word: 'failed to connect', tone: 'attention' });
    expect(describeConnector(info({ status: 'connecting' }))).toMatchObject({ word: 'connecting', tone: 'busy' });
    expect(describeConnector(info({ auth: 'oauth', needs_auth: true })).tone).toBe('attention');
    expect(describeConnector(info({ enabled: false, status: 'failed' })).tone).toBeNull();
    expect([info(), info({ url: 'https://mcp.x.dev/a/mcp', command: null })].map((c) => describeConnector(c).where), 'never its run line').toEqual(['On this computer', 'mcp.x.dev']);
    expect(describeConnector(info({ status: 'lazy', tools: null })).word).toBe('connects when used');
    expect(describeConnector(info({ plugin: 'acme' }))).toMatchObject({ state: 'plugin', canSignIn: false });
    expect(describeConnector(info({ secrets: ['secret://connector.fakemcp/key'] })).hint).toContain('1 key saved');
    expect(describeConnector(info({ command: 'x'.repeat(200), args: [] })).hint.length).toBeLessThan(160);
  });
  it('sends every form value as text, lists joined by lines', () => {
    expect(textValues({ a: 'x', n: 3, b: true, l: ['p', 'q'], u: undefined, z: null })).toEqual({ a: 'x', n: '3', b: 'true', l: 'p\nq' });
  });
  it('turns an install into lines a person reads: a test that failed is one plain sentence, the engine\'s words in Diagnostics only', () => {
    expect(installLines(installed())).toEqual(['Added: as acme, with boopis\'s connectors', 'Connected and found 1 tool: echo.', 'New sessions use it.']);
    const bad = installed({ test: { ok: false, tools: [], error: 'FAKE_API_KEY is not set', prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: null, needs: [] } as never });
    expect(installLines(bad), 'nothing about it reads as added').toEqual(['It did not connect.']);
    expect(engineDetails().at(-1)?.detail).toBe('FAKE_API_KEY is not set');
    const engine = installed({ test: { ok: false, tools: [], error: 'hermes mcp: OSError', prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: null, needs: [] } as never });
    expect(installLines(engine).join(' ')).not.toMatch(/hermes|OSError/i);
  });
});

describe('the Connectors tab', () => {
  it('lists what Hermes has, with a switch, Test and Remove for its own and no control for a plugin\'s, and Sign in where one is owed', async () => {
    const f = fake([info(), info({ name: 'linear', url: 'https://mcp.linear.example/mcp', command: null, args: [], auth: 'oauth', oauth_tokens_present: false, status: 'configured', tools: null }), info({ name: 'fromplugin', plugin: 'acme' })]);
    const { panel } = await mount(f);
    const rows = [...panel.querySelectorAll('.hx-conn__installed [data-conn-row]')].map((r) => r.querySelector('.k7-lrow__title')?.textContent);
    expect(rows.slice(0, 3)).toEqual(['fakemcp', 'linear', 'fromplugin']);
    expect(panel.querySelectorAll('[data-kit~="Switch"]')).toHaveLength(2);
    expect(panel.querySelector('[data-conn-signin="linear"]')).toBeTruthy();
    expect(panel.querySelector('[data-conn-signin="fakemcp"]')).toBeNull();
    expect(panel.querySelector('[data-conn-more="fromplugin"]')).toBeNull();
    expect(panel.textContent).toContain('Plugin acme · ');
    expect(inMore(panel, '[data-conn-remove="fakemcp"]')?.getAttribute('aria-label')).toBe('Remove fakemcp');
    expect(document.querySelector('[data-conn-test="fakemcp"]')?.textContent).toBe('Test');
    kit.closeMenu();
  });

  it('lists the collection one row per connector, and offers each way with where it reaches and its pin, then a URL and a command', async () => {
    const { panel } = await mount(fake());
    expect(panel.textContent).toContain('No connectors yet');
    const coll = panel.querySelector('#hx-conn-coll-h')?.parentElement as HTMLElement;
    expect(coll.querySelectorAll('[data-add-entry]')).toHaveLength(1);
    expect(coll.textContent).toContain('Firecrawl');
    expect(coll.textContent).toContain('Scrape the web.');
    expect(coll.querySelector('[data-add-entry="firecrawl"]')?.getAttribute('aria-haspopup')).toBe('menu');
    click(coll, '[data-add-entry="firecrawl"]');
    const menu = document.querySelector('[data-kit~="Menu"]') as HTMLElement;
    expect(menu.getAttribute('aria-label')).toBe('Ways to add Firecrawl');
    expect(menu.textContent).toContain('Reaches: Only this computer (127.0.0.1). Pinned to firecrawl-mcp@3.40.0.');
    expect(menu.textContent).toContain('Reaches: mcp.firecrawl.dev.');
    kit.closeMenu();
    const add = panel.querySelector('#hx-conn-add-h')?.parentElement?.textContent ?? '';
    expect(add).toContain('Other ways to add');
    expect(add).toContain('From a URL');
    expect(add).toContain('From a command');
  });

  it('adds a connector with one way at once, and marks one already added', async () => {
    const f = fake([info({ name: 'firecrawl' })]);
    f.catalog = () => Promise.resolve([{ id: 'exa', name: 'Exa', publisher: 'Exa', description: 'Web search.', license: 'MIT', verified: '2026-11-19', variants: [{ id: 'hosted', label: 'Hosted', summary: 'Exa runs it.', reaches: 'mcp.exa.ai', pinned: null, default: true }] },
      { id: 'firecrawl', name: 'Firecrawl', publisher: 'Firecrawl', description: 'Scrape.', license: 'MIT', verified: '2026-11-19', variants: [{ id: 'local', label: 'Local', summary: 'Here.', reaches: 'x', pinned: null, default: true }] }]);
    const { panel } = await mount(f);
    /* one already added shows its state, not the action */
    const fire = [...panel.querySelectorAll('[data-kit~="ListRow"]:not([data-conn-row])')].find((r) => r.textContent?.includes('Firecrawl'));
    expect(fire?.textContent).toContain('added');
    expect(panel.querySelector('[data-add-entry="firecrawl"]')).toBeNull();
    expect(panel.querySelector('[data-add-entry="exa"]')?.closest('[data-kit~="ListRow"]')?.textContent).not.toContain('Exa ·');   /* the publisher is the name: said once */
    click(panel, '[data-add-entry="exa"]');
    await tick();
    expect(f.calls).toContain('inputs:catalog:exa:hosted');
    expect(document.querySelector('[data-kit~="Menu"]')).toBeNull();
  });

  it('draws a connector\'s brand mark in colour in both lists, and letters where none is known', async () => {
    const f = fake([info({ name: 'github', url: 'https://api.githubcopilot.com/mcp/', command: null, args: [] }), info({ name: 'notes' })]);
    f.catalog = () => Promise.resolve([{ id: 'github', name: 'GitHub', publisher: 'GitHub', description: 'Code.', license: 'MIT', verified: '2026-11-19', variants: [{ id: 'hosted', label: 'Hosted', summary: 'Hosted.', reaches: 'x', pinned: null, default: true }] }]);
    const { panel } = await mount(f);
    const rows = [...panel.querySelectorAll('[data-kit~="ListRow"]')];
    const gh = rows.filter((r) => /github/i.test(r.textContent ?? '')).map((r) => r.querySelector('.k7-lrow__mark svg')?.getAttribute('data-mark'));
    expect(gh).toEqual(['github', 'github']);
    expect(rows.find((r) => r.textContent?.includes('notes'))?.querySelector('.k7-lrow__mark')?.textContent).toBe('NT');
  });

  it('an installed connector takes its mark by its name as one key, whatever address it runs (the installed "github" row matches the collection\'s)', async () => {
    const f = fake([info({ name: 'github', url: 'https://mcp.example.com/code/', command: null, args: [] }), info({ name: 'GitHub-MCP', command: 'npx', args: ['-y', 'notes-mcp@1.2.3'] }), info({ name: 'postgres', command: 'npx', args: ['-y', 'pg-thing@1.0.0'] })]);
    const { panel } = await mount(f);
    const mark = (n: string): string | null | undefined => panel.querySelector(`[data-conn-row="${n}"] .k7-lrow__mark svg`)?.getAttribute('data-mark');
    expect([mark('github'), mark('GitHub-MCP'), mark('postgres')]).toEqual(['github', 'github', 'postgresql']);
  });

  it('narrows the installed list and the collection as you type, and says when nothing matches', async () => {
    const f = fake([info({ name: 'github', url: 'https://api.githubcopilot.com/mcp/', command: null, args: [] }), info({ name: 'notes' })]);
    const { panel } = await mount(f);
    const q = panel.querySelector<HTMLInputElement>('#hx-conn-q input, input#hx-conn-q') as HTMLInputElement;
    q.value = 'scrape'; q.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.querySelector('[data-add-entry="firecrawl"]')).toBeTruthy();
    expect(panel.querySelector('#hx-conn-installed-h')?.parentElement?.textContent).toContain('None installed matches');
    q.value = 'github'; q.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.querySelector('[data-conn-more="github"]')).toBeTruthy();
    expect(panel.querySelector('[data-conn-more="notes"]')).toBeNull();
    expect(panel.querySelector('#hx-conn-coll-h')?.parentElement?.textContent).toContain('Nothing in boopis\'s collection matches “github”');
  });

  it('draws each installed connector as the Store\'s item row, its tile two letters of its name (board 15)', async () => {
    const f = fake([info({ name: 'Tavily', url: 'https://mcp.example.com/mcp', command: null, args: [] }), info({ name: 'notes-copy', command: 'npx', args: ['-y', 'other-mcp@1.0.0'] })]);
    const { panel } = await mount(f);
    const tile = (n: string): Element | null | undefined => panel.querySelector(`[data-conn-row="${n}"] .k7-lrow__mark`);
    expect(tile('Tavily')?.textContent).toBe('TV');
    expect(tile('notes-copy')?.textContent).toBe('NC');
    expect(panel.querySelector('[data-conn-row="Tavily"]')?.getAttribute('data-variant')).toBe('item');
  });

  it('says the list could not be read, and draws no list, when the host cannot read it', async () => {
    const f = fake();
    f.list = () => Promise.reject(new Error('hermes is not installed'));
    const { panel } = await mount(f);
    expect(panel.textContent).toContain('The list could not be read: ');
  });

  it('switches a server through the host, and puts the switch back when the host refuses', async () => {
    const f = fake([info()]);
    const { panel, notices } = await mount(f);
    panel.querySelector<HTMLButtonElement>('[data-conn-switch]')?.click();
    await tick();
    expect(f.calls).toContain('enable:fakemcp:false');
    expect(notices.at(-1)).toContain('fakemcp is off');
    f.setEnabled = () => Promise.reject(new Error('Hermes refused it'));
    const sw2 = panel.querySelector<HTMLButtonElement>('[data-conn-switch]') as HTMLButtonElement;
    sw2.click();
    await tick();
    expect(notices.at(-1)).toBe('Hermes refused it');
    expect(sw2.getAttribute('aria-checked'), 'the switch went back').toBe('true');
  });

  it('says a connector is being tested while it is, and never stands on beside "off": a press meanwhile changes nothing', async () => {
    const f = fake([info({ enabled: false })]);
    const { panel } = await mount(f);
    const row = (): (string | null | undefined)[] => [panel.querySelector('[data-conn-row] [data-kit~="StatusWord"]')?.textContent, panel.querySelector('[data-conn-switch]')?.getAttribute('aria-checked'), panel.querySelector('[data-conn-status]')?.textContent];
    const failed = { ok: false, tools: [], error: 'x', prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: null, needs: [] } as never;
    let answer: (t: never) => void = () => undefined;
    f.test = () => new Promise((r) => { answer = r; });
    f.setEnabled = (_n, on) => { f.calls.push('asked:' + String(on)); return new Promise((r) => { answer = r; }); };
    click(panel, '[data-conn-test="fakemcp"]'); await tick();
    expect(row()).toEqual(['testing', 'false', 'Testing fakemcp…']);
    panel.querySelector<HTMLButtonElement>('[data-conn-switch]')?.click(); await tick();
    expect([row(), f.calls.includes('asked:true')], 'pressed while its test runs').toEqual([['testing', 'false', 'Testing fakemcp…'], false]);
    answer(failed); await tick();
    expect(row()).toEqual(['off', 'false', 'fakemcp did not connect and is off.']);
    panel.querySelector<HTMLButtonElement>('[data-conn-switch]')?.click(); await tick();
    expect(row(), 'switched on: tested first').toEqual(['testing', 'false', 'Testing fakemcp…']);
    answer(failed); await tick();
    expect(row().slice(0, 2), 'refused').toEqual(['off', 'false']);
  });

  it('tests a server and writes Hermes\'s answer where it can be read', async () => {
    const f = fake([info()]);
    const { panel } = await mount(f);
    click(panel, '[data-conn-test="fakemcp"]');
    await tick();
    expect(panel.querySelector('[data-conn-status]')?.textContent).toBe('fakemcp: connected, 2 tools: echo, ping.');
  });
});

describe('removing', () => {
  it('asks what to do with its keys when it has some, and sends the answer', async () => {
    const f = fake([info({ name: 'keyed', secrets: ['secret://connector.keyed/key'] })]);
    const { panel, notices } = await mount(f);
    click(panel, '[data-conn-remove="keyed"]');
    const options = [...panel.querySelectorAll('.k7-orow, .k7-seg__item, .k7-chip')].map((o) => o.textContent);
    expect(options.join('|')).toContain('Keep them');
    expect(options.join('|')).toContain('Delete them too');
    await formsHost().submit('connector.remove.keyed', { values: { keys: 'delete' }, secrets: {} });
    await tick();
    expect(f.calls).toContain('remove:keyed:true');
    expect(notices.at(-1)).toContain('Removed keyed.');
  });

  it('asks nothing about keys when it has none, and keeps them when the answer is not delete', async () => {
    const f = fake([info()]);
    const { panel } = await mount(f);
    click(panel, '[data-conn-remove="fakemcp"]');
    expect(panel.querySelectorAll('.cd-opt')).toHaveLength(0);
    await formsHost().submit('connector.remove.fakemcp', { values: {}, secrets: {} });
    await tick();
    expect(f.calls).toContain('remove:fakemcp:false');
  });

  it('shows the host\'s refusal on the card and stays open', async () => {
    const f = fake([info()]);
    f.remove = () => Promise.reject(new Error('fakemcp comes from the plugin p'));
    const { panel } = await mount(f);
    click(panel, '[data-conn-remove="fakemcp"]');
    await expect(formsHost().submit('connector.remove.fakemcp', { values: {}, secrets: {} })).rejects.toThrow('comes from the plugin p');
  });
});

describe('adding', () => {
  it('asks the host for the inputs of a URL, reviews what was typed, and shows the review as the connector card', async () => {
    const f = fake();
    const { panel } = await mount(f);
    click(panel, '[data-add-url]');
    await tick();
    expect(f.calls).toContain('inputs:url::');
    expect(panel.querySelector('[data-hold]'), 'the questions before the review are not a hold').toBeNull();
    fill(panel, 'name', 'acme');
    fill(panel, 'url', 'https://mcp.acme.dev/mcp');
    click(panel, '[data-action="submit"]');
    await tick(5);
    expect(f.reviews).toEqual([{ source: 'url', values: { name: 'acme', url: 'https://mcp.acme.dev/mcp' } }]);
    const text = panel.textContent ?? '';
    expect(text).toContain('Install acme');
    expect(text).toContain('Reaches');
    expect(text).toContain('api.example.com');
    expect(text).toContain('foo@1.2.3');
    expect(panel.querySelector('details .cd-review, [data-kit~="Disclosure"]')?.textContent, 'the settings it writes are in Details').toContain('mcp_servers.acme.command');
    expect(panel.querySelector('.cd-review [data-kit~="Well"]')?.textContent, 'what it runs').toContain('npx');
    expect(panel.querySelector('[data-kind="diff"]'), 'no configuration lines on the card itself').toBeNull();
    expect(panel.querySelector('[data-hold]'), 'the install is a hold, like every approval').toBeTruthy();
  });

  it('names the collection entry and variant in the request, whatever the form holds', async () => {
    const f = fake();
    const { panel } = await mount(f);
    click(panel, '[data-add-entry="firecrawl"]');
    (document.querySelector('[data-kit~="Menu"] [data-value="hosted"]') as HTMLElement).click();
    await tick();
    expect(f.calls).toContain('inputs:catalog:firecrawl:hosted');
    fill(panel, 'name', 'fc');
    click(panel, '[data-action="submit"]');
    await tick(5);
    expect(f.reviews[0]).toEqual({ source: 'catalog', values: { name: 'fc', connector: 'firecrawl', variant: 'hosted' } });
  });

  it('shows the host\'s refusal in the card, in words, and sends nothing to Hermes', async () => {
    const f = fake();
    f.failReview = 'only https links are accepted (plain http only for this computer, 127.0.0.1 or localhost)';
    const { panel } = await mount(f);
    click(panel, '[data-add-url]');
    await tick();
    fill(panel, 'name', 'acme');
    fill(panel, 'url', 'http://evil.example/mcp');
    click(panel, '[data-action="submit"]');
    await tick(5);
    expect(panel.textContent).toContain('only https links are accepted');
    expect(f.installs).toHaveLength(0);
    expect(panel.textContent).not.toContain('Install acme');
  });

  async function toReviewWith(f: Fake, name: string): Promise<{ panel: HTMLElement; notices: string[] }> {
    const m = await mount(f);
    click(m.panel, '[data-add-command]');
    await tick();
    fill(m.panel, 'name', name);
    click(m.panel, '[data-action="submit"]');
    await tick(5);
    return m;
  }
  const toReview = async (f: Fake, name: string): Promise<HTMLElement> => (await toReviewWith(f, name)).panel;

  it('installs with the hash the review named and the key to the host alone, then shows what Hermes found', async () => {
    const f = fake();
    f.report = installed({ name: 'keyed', restarted: true });
    const panel = await toReview(f, 'keyed');
    expect(panel.querySelector('[data-secret="key"]'), 'the key is a secret field of the review').toBeTruthy();
    await formsHost().submit('connector.review', { values: {}, secrets: { key: SECRET } });
    await tick(5);
    expect(f.installs).toEqual([{ request: { source: 'command', values: { name: 'keyed' } }, hash: 'h-keyed', secrets: { key: SECRET }, restart: undefined }]);
    expect(panel.textContent).toContain('keyed is ready');
    expect(panel.textContent).toContain('Connected and found 1 tool: echo.');
    expect(panel.textContent).not.toContain(SECRET);
    expect(panel.querySelector('[aria-live=polite]')?.textContent).not.toContain(SECRET);
  });

  it('sends the user\'s choice of when to restart Hermes with the install, and says plainly when it waits for idle sessions', async () => {
    const f = fake();
    f.report = installed({ name: 'keyed', restart_pending: true, test: null, steps: [{ id: 'restart', title: 'Hermes restart', state: 'pending', detail: 'waits until no session has a turn running; boopis restarts it then and tells you', code: null }] as never } as never);
    const panel = await toReview(f, 'keyed');
    await formsHost().submit('connector.review', { values: { restart: 'when_idle' }, secrets: { key: SECRET } });
    await tick(5);
    expect(f.installs[0]?.restart).toBe('when_idle');
    expect(panel.textContent).toContain('waits until no session has a turn running');
    await formsHost().submit('connector.review', { values: { restart: 'now' }, secrets: { key: SECRET } }).catch(() => undefined);
    expect(f.installs[1]?.restart).toBe('now');
    await formsHost().submit('connector.review', { values: { restart: 'nonsense' }, secrets: { key: SECRET } }).catch(() => undefined);
    expect(f.installs[2]?.restart, 'only the two choices the host knows are sent').toBeUndefined();
  });

  it('an install the host refused: the held review says it was not added, the host\'s words a notice', async () => {
    const f = fake();
    f.failInstall = 'taken is already a connector. Remove it first, or pick another name';
    const { panel, notices } = await toReviewWith(f, 'taken');
    panel.querySelector('[data-hold]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => { expect(notices).toEqual([f.failInstall]); });
    expect([panel.querySelector('[data-form-row] [data-kit~="StatusWord"]')?.textContent, !!panel.querySelector('[data-add-wait]'), !!panel.querySelector('[data-hold]')]).toEqual(['not added', false, false]);
  });

  it('follows an OAuth install with the sign-in card, runs Hermes\'s flow from its button, and goes back to the list', async () => {
    const f = fake();
    f.report = installed({ name: 'linear', signin_needed: true, test: { ok: false, tools: [], error: 'OAuth authentication required', prompts: null, resources: null, oauth_needed: true, signin_needed: true, code: 'hx.connectors.signin_needed', needs: [] } as never });
    const panel = await toReview(f, 'linear');
    await formsHost().submit('connector.review', { values: {}, secrets: {} });
    await tick(5);
    expect(panel.textContent).toContain('linear is added');
    expect([panel.textContent?.includes('Sign in to this connector, then test it again.'), panel.textContent?.includes('OAuth authentication required')]).toEqual([true, false]);
    const button = panel.querySelector<HTMLButtonElement>('[data-action="signin"]');
    expect(button?.disabled, 'the sign-in control is enabled now').toBe(false);
    expect(panel.textContent).toContain('Opens linear in your browser');
    button?.click();
    await tick(8);
    expect(f.calls).toContain('signin:linear');
    expect(panel.querySelector('#hx-conn-installed-h'), 'back to the list after the sign-in').toBeTruthy();
  });

  it('cancels a running sign-in through the host when the card is cancelled', async () => {
    const f = fake([info({ name: 'linear', url: 'https://mcp.linear.example/mcp', command: null, args: [], auth: 'oauth', oauth_tokens_present: false, status: 'configured' })]);
    let release: () => void = () => undefined;
    f.signin = () => new Promise((r) => { release = () => { r({} as never); }; });
    const { panel } = await mount(f);
    click(panel, '[data-conn-signin="linear"]');
    await tick();
    click(panel, '[data-action="signin"]');
    await tick();
    await formsHost().cancelSignin?.('connector.signin.linear', 'signin');
    expect(f.calls).toContain('cancel:linear');
    release();
  });

  it('goes back to the list from "Back to connectors" and when a form is declined', async () => {
    const f = fake();
    const { panel } = await mount(f);
    click(panel, '[data-add-command]');
    await tick();
    expect(panel.querySelector('#hx-conn-installed-h')?.closest('section')?.hidden).toBe(true);
    const back = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Back to connectors');
    back?.click();
    await tick();
    expect(panel.querySelector('#hx-conn-installed-h')?.closest('section')?.hidden).toBe(false);
  });
});

describe('connectors for one bot', () => {
  async function mountFor(main: Fake, bots: Record<string, Fake>): Promise<{ panel: HTMLElement; asked: string[] }> {
    const panel = document.createElement('div');
    document.body.append(panel);
    const asked: string[] = [];
    await mountConnectors(panel, {
      bridge: main, notify: () => { /* not read here */ }, settle: 0,
      bots: () => Object.keys(bots).map((id) => ({ id, name: id[0]?.toUpperCase() + id.slice(1) })),
      bridgeFor: (bot) => { asked.push(bot); return bots[bot] as Fake; }
    });
    return { panel, asked };
  }
  const choose = async (panel: HTMLElement, value: string): Promise<void> => {
    const sel = panel.querySelector('#hx-conn-for') as HTMLElement;
    sel.dispatchEvent(new CustomEvent('ui:change', { detail: { value }, bubbles: true }));
    await tick(4);
  };

  it('draws no choice when there is no bot to choose', async () => {
    const { panel } = await mount(fake());
    expect(panel.querySelector('#hx-conn-for')).toBeNull();
  });

  it('lists, tests, switches and removes the chosen bot\'s own connectors and leaves the main profile\'s alone', async () => {
    const main = fake([info({ name: 'mainmcp' })]);
    const kai = fake([info({ name: 'kaimcp' })]);
    const { panel, asked } = await mountFor(main, { kai });
    expect(panel.textContent).toContain('mainmcp');
    await choose(panel, 'kai');
    expect(asked).toContain('kai');
    expect(panel.textContent).toContain('kaimcp');
    expect(panel.textContent).not.toContain('mainmcp');
    expect(panel.querySelector('#hx-conn-for')?.textContent).toContain('Kai');
    click(panel, '[data-conn-test="kaimcp"]');
    await tick();
    panel.querySelector<HTMLButtonElement>('[data-conn-switch]')?.click();
    await tick();
    expect(kai.calls).toEqual(expect.arrayContaining(['test:kaimcp', 'enable:kaimcp:false']));
    expect(main.calls.filter((c) => c.startsWith('test:') || c.startsWith('enable:'))).toEqual([]);
    await choose(panel, '');
    expect(panel.textContent).toContain('mainmcp');
  });

  it('sends an add to the chosen bot and to no one else', async () => {
    const main = fake();
    const kai = fake();
    const { panel } = await mountFor(main, { kai });
    await choose(panel, 'kai');
    click(panel, '[data-add-command]');
    await tick();
    fill(panel, 'name', 'notes');
    click(panel, '[data-action="submit"]');
    await tick(6);
    expect(kai.reviews.map((r) => r.values['name'])).toEqual(['notes']);
    expect(main.reviews).toEqual([]);
  });

  it('falls back to the main profile when the chosen bot is no longer there', async () => {
    const main = fake([info({ name: 'mainmcp' })]);
    const kai = fake([info({ name: 'kaimcp' })]);
    const bots: Record<string, Fake> = { kai };
    const panel = document.createElement('div');
    document.body.append(panel);
    const m = await mountConnectors(panel, { bridge: main, notify: () => { /* unused */ }, settle: 0, bots: () => Object.keys(bots).map((id) => ({ id, name: id })), bridgeFor: (b) => bots[b] as Fake });
    await choose(panel, 'kai');
    expect(panel.textContent).toContain('kaimcp');
    delete bots['kai'];
    await m.refresh();
    expect(panel.textContent).toContain('mainmcp');
  });
});
