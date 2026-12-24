// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../data';
import { createMockProvider } from '../data/mock-provider';
import { formsHost, useFormsHost } from '../modules/cards/forms-host';
import { connectorAdder, connectorState } from './connector-add';
import { installLines, mountConnectors } from './connectors';
import { engineDetails } from './errors';
import type { ConnectorInfo, ConnectorInstall, ConnectorTest, ConnectorsBridge } from './connectors-bridge';

const NPM = 'npm: not installed and lazy installs are disabled: node, npm — enable security.allow_lazy_installs or run `hermes pm install`';
const row = (o: Partial<ConnectorInfo> = {}): ConnectorInfo => ({ name: 'context7', transport: 'stdio', url: null, command: 'npx', args: ['-y', '@upstash/context7-mcp@4.7.3'], env: [], auth: null, oauth_tokens_present: null, enabled: true, plugin: null, status: 'failed', tools: null, needs_auth: false, secrets: [], ...o });
const test = (o: Partial<ConnectorTest> = {}): ConnectorTest => ({ ok: false, tools: [], error: NPM, prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: 'hx.connectors.program_missing', needs: ['npm', 'node'], ...o }) as ConnectorTest;
const NEEDS = 'Install Node.js, then test it again.';
const NOTE = 'An open session keeps the tools it started with; sessions you start now see the change.';
const report = (t: ConnectorTest | null): ConnectorInstall => ({ name: 'context7', steps: [{ id: 'add', title: 'Added', state: 'done', detail: 'as context7, with kai\'s connectors', code: null },
  ...(t ? [{ id: 'test', title: 'Connection test', state: t.ok ? 'done' : 'blocked', detail: t.ok ? 'connected, 1 tool' : t.error, code: null }] : [])], test: t, signin_needed: false, restarted: false, restart_pending: false, notes: [NOTE] }) as unknown as ConnectorInstall;
const form = (id: string, hold: boolean, effect: string | null = null) => ({ form_id: id, kind: 'connector', title: 'Context7', body: '', sensitive: false, origin: 'host', schema: { type: 'object', properties: {}, required: [] }, submit: { label: hold ? 'Install' : 'Review', hold }, cancel: { label: 'Not now' }, diff: [], contents: [], pinned: null, effect }) as never;

interface Fake extends ConnectorsBridge { switched: string[]; installs: string[]; tests: string[]; signins: string[]; servers: ConnectorInfo[]; done: ConnectorTest | null; now: ConnectorTest }
function fake(bot: string | null = null): Fake {
  const f: Fake = {
    switched: [], installs: [], tests: [], signins: [], servers: [], done: test({ ok: true, error: null, tools: [{ name: 'resolve-library-id', description: '' }] }), now: test(),
    catalog: () => Promise.resolve([{ id: 'context7', name: 'Context7', publisher: 'Upstash', description: 'Docs.', license: 'MIT', verified: '2026-11-19', variants: [{ id: 'local', label: 'Local', summary: 'Runs here.', reaches: 'context7.com', pinned: '@upstash/context7-mcp@4.7.3', default: true }] }] as never),
    inputs: () => Promise.resolve(form('connector.catalog', false)),
    review: () => Promise.resolve({ name: 'context7', plan_hash: 'h-context7', form: form('connector.review', true, `Adds it to ${bot ? bot + '\'s' : 'the main profile\'s'} connectors and tests the connection.`) } as never),
    install: (_r, hash) => { f.installs.push(hash); f.servers.push(row()); return Promise.resolve(report(f.done)); },
    list: () => Promise.resolve(f.servers),
    test: (name) => { f.tests.push(name); return Promise.resolve(f.now); },
    setEnabled: (name, on) => { f.switched.push(`${name}:${String(on)}`); f.servers = f.servers.map((c) => ({ ...c, enabled: on && f.now.ok })); return Promise.resolve(on ? f.now : null); }, remove: () => Promise.reject(new Error('not used')), signin: (name) => { f.signins.push(name); f.now = test({ ok: true, error: null, code: null, needs: [] }); return Promise.resolve({ name } as never); },
    cancelSignin: () => Promise.resolve(), login: () => Promise.reject(new Error('not used'))
  };
  return f;
}
const tick = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms));
let main: Fake, kai: Fake;
const shown = document.createElement('div'), said: string[] = [];
const bridges = (p: string | null): ConnectorsBridge => (p === 'kai' ? kai : main);
async function addFor(made: Promise<readonly string[]>): Promise<Awaited<ReturnType<ReturnType<typeof connectorAdder>>>> {
  const run = connectorAdder(bridges, 0)('context7', { show: (...kids) => { shown.replaceChildren(...kids); }, choose: () => Promise.resolve(null), names: () => ['kai'], ready: () => made });
  await tick(); await formsHost().submit('connector.catalog', { values: {}, secrets: {} });
  await tick(); said.push(shown.textContent ?? ''); shown.querySelector('[data-hold]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true, cancelable: true })); await tick(30);
  return run;
}
beforeEach(() => { main = fake(); kai = fake('kai'); useFormsHost(null); });

describe('the store row\'s add, for the bots it names', () => {
  it('waits for kai to be made, then installs into kai\'s own profile and never the main one', async () => {
    let made = (_ids: readonly string[]): void => undefined;
    const end = addFor(new Promise((r) => { made = r; }));
    await tick(30);
    expect(kai.installs, 'nothing before kai is made').toEqual([]);
    const word = (): string => shown.querySelector('[data-form-row] [data-kit~="StatusWord"]')?.textContent ?? '';
    await vi.waitFor(() => { expect(word(), 'the folded review says what the row says').toBe('adds once kai is made'); });
    await vi.waitFor(() => { expect(shown.textContent, 'the review answered once held (its hold awaited nothing), its row saying what was chosen').toContain('You chose to add Context7 for kai'); });
    expect(shown.querySelector('[data-hold]'), 'no hold left drawn').toBeNull();
    made(['kai']);
    await vi.waitFor(() => { expect(word(), 'then it is added').toBe('adding'); });
    expect(await end).toEqual({ state: 'added' });
    expect([kai.installs, main.installs]).toEqual([['h-context7'], []]);
    expect(said.pop(), 'the review is kai\'s own: the host says where it goes').toContain('Adds it to kai\'s connectors and tests the connection.');
  });
  it('every wait on the host shows: a status line while the form comes, Review busy with the line while the review is read', async () => {
    let give: (f: unknown) => void = () => undefined, answer: (r: unknown) => void = () => undefined;
    kai.inputs = () => new Promise((r) => { give = r as (f: unknown) => void; });
    kai.review = () => new Promise((r) => { answer = r as (r: unknown) => void; });
    document.body.replaceChildren(shown);
    const waits = (): string | null => shown.querySelector('[data-add-wait]')?.textContent ?? null;
    void connectorAdder(bridges, 0)('context7', { show: (...kids) => { shown.replaceChildren(...kids); }, choose: () => Promise.resolve(null), names: () => ['kai'], ready: () => Promise.resolve(['kai']) });
    await tick();
    expect(waits()).toContain('Getting the form');
    give(form('connector.catalog', false)); await tick();
    expect(waits()).toBeNull();
    shown.querySelector<HTMLElement>('[data-action="submit"]')?.click(); await tick();
    expect([waits(), !!shown.querySelector('[aria-busy="true"]')], 'Review is busy and the card says it works').toEqual([expect.stringContaining('Checking what it adds'), true]);
    answer({ name: 'context7', plan_hash: 'h-context7', form: form('connector.review', true, 'Adds it to kai\'s connectors and tests the connection.') }); await tick(30);
    expect([waits(), !!shown.querySelector('[data-hold]')], 'the next card has come').toEqual([null, true]);
  });
  it('added but not connecting is no "added": the catalog\'s sentence for the test\'s code (the programs it needs named), else where to test it', async () => {
    kai.done = test();
    expect(await addFor(Promise.resolve(['kai']))).toEqual({ state: 'added', broken: NEEDS });
    kai = fake('kai'); kai.done = test({ code: 'hx.connectors.timed_out', needs: [], error: 'timed out after 30s' });
    expect((await addFor(Promise.resolve(['kai']))).broken).toBe('Wait a moment, then test this connector again.');
    kai = fake('kai'); kai.done = test({ code: null, needs: [], error: 'Connection refused. Retried 3 times.' });
    expect((await addFor(Promise.resolve(['kai']))).broken, 'no code: the engine\'s words stay out').toBe('It did not connect.');
    kai = fake('kai'); kai.done = null; kai.now = test({ ok: true, error: null });
    expect(await addFor(Promise.resolve(['kai'])), 'no test in the report: the same test Settings runs').toEqual({ state: 'added' });
    expect(kai.tests).toEqual(['context7']);
  });
});

describe('an add for more than one bot', () => {
  const pair = (nina: Fake) => (p: string | null): ConnectorsBridge => (p === 'nina' ? nina : bridges(p));
  it('signs in each bot that owes it: a sign-in is kept in the bot\'s own profile', async () => {
    const nina = fake('nina'), owed = { ...report(null), signin_needed: true };
    for (const f of [kai, nina]) f.install = () => Promise.resolve(owed);
    const run = connectorAdder(pair(nina), 0)('context7', { show: (...kids) => { shown.replaceChildren(...kids); }, choose: () => Promise.resolve(null), names: () => ['kai', 'nina'], ready: () => Promise.resolve(['kai', 'nina']) });
    await tick(); await formsHost().submit('connector.catalog', { values: {}, secrets: {} });
    await tick(); shown.querySelector('[data-hold]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true, cancelable: true })); await tick(30);
    await formsHost().signin('connector.signin', 'signin');
    expect(await run).toEqual({ state: 'added' });
    expect([kai.signins, nina.signins]).toEqual([['context7'], ['context7']]);
  });
  it('is not there while one of them lacks it', async () => {
    const nina = fake('nina');
    kai.servers = [row({ status: 'connected', tools: 2 })];
    expect(await connectorState(pair(nina))('context7', ['kai', 'nina'])).toBeNull();
    nina.servers = [row({ status: 'connected', tools: 2 })];
    expect(await connectorState(pair(nina))('context7', ['kai', 'nina'])).toEqual({});
  });
  it('offers only the ways that can run here, and says what to install when none can', async () => {
    const variant = (id: string, missing: string | null): object => ({ id, label: id, summary: '', reaches: '', pinned: null, default: false, missing });
    const entry = (await main.catalog())[0], asked: string[][] = [];
    const offer = (variants: object[]): void => { main.catalog = () => Promise.resolve([{ ...entry, variants }] as never); };
    const add = (): Promise<unknown> => connectorAdder(bridges, 0)('context7', { show: () => undefined, choose: (w) => { asked.push(w.map((x) => x.value)); return Promise.resolve(null); }, names: () => ['kai'], ready: () => Promise.resolve(['kai']) });
    offer([variant('a', null), variant('b', 'docker'), variant('c', null)]);
    expect(await add()).toEqual({ state: 'cancelled' });
    expect(asked).toEqual([['a', 'c']]);
    offer([variant('b', 'docker')]);
    await expect(add()).rejects.toThrow('Docker');
  });
  it('gives the app its own forms back, however it ended', async () => {
    setProvider(createMockProvider({ simulate: false }));
    const app = formsHost();
    await addFor(Promise.resolve(['kai']));
    expect(formsHost()).toBe(app);
    kai.inputs = () => Promise.reject(new Error('no'));
    await expect(connectorAdder(bridges, 0)('context7', { show: () => undefined, choose: () => Promise.resolve(null), names: () => ['kai'], ready: () => Promise.resolve(['kai']) })).rejects.toThrow();
    expect(formsHost()).toBe(app);
  });
});

describe('the row read back, from each bot\'s own list', () => {
  it('kai lacks it (though the main profile has it): not there; failed: the test says why; connected: added', async () => {
    const state = connectorState(bridges);
    main.servers = [row({ status: 'connected' })];
    expect(await state('context7', ['kai'])).toBeNull();
    kai.servers = [row()];
    expect(await state('context7', ['kai'])).toEqual({ broken: NEEDS });
    kai.servers = [row({ status: 'connected', tools: 2 })];
    expect(await state('context7', ['kai'])).toEqual({});
    kai.servers = [row({ status: 'connected', auth: 'oauth', oauth_tokens_present: false })];
    expect(await state('context7', ['kai'])).toEqual({ signin: true });
  });
  it('Test again runs the test though the list says connected; Sign in signs each bot in that owes it, then tests', async () => {
    const state = connectorState(bridges);
    kai.servers = [row({ status: 'connected', tools: 2 })];
    expect([await state('context7', ['kai'], 'test'), kai.tests]).toEqual([{ broken: NEEDS }, ['context7']]);
    kai.now = test({ ok: false, error: 'needs auth', code: 'hx.connectors.signin_needed', needs: [], oauth_needed: true, signin_needed: true });
    expect(await state('context7', ['kai'], 'test'), 'the test owes a sign-in: the row offers it').toEqual({ signin: true });
    kai.servers = [row({ status: 'disabled', enabled: false })]; kai.now = test();
    expect([await state('context7', ['kai']), kai.tests.length], 'off after it failed: said without another test').toEqual([{ broken: 'It is off.', unsure: true }, 2]);
    kai.now = test({ ok: true, error: null, code: null, needs: [] });
    expect([await state('context7', ['kai'], 'test'), kai.switched, kai.servers[0]?.enabled], 'Test again switches it on once it connects').toEqual([{}, ['context7:true'], true]);
    kai.servers = [row({ status: 'failed', auth: 'oauth', oauth_tokens_present: false })];
    expect([await state('context7', ['kai'], 'signin'), kai.signins]).toEqual([{}, ['context7']]);
  });
});

describe('Settings › Connectors says the same', () => {
  it('a failed test there says the catalog\'s sentence for its code, the one the store row says', async () => {
    setProvider(createMockProvider({ simulate: false })); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    kai.servers = [row()];
    const panel = document.createElement('div'); document.body.replaceChildren(panel);
    await mountConnectors(panel, { bridge: kai, notify: () => undefined, settle: 0 });
    panel.querySelector<HTMLElement>('[data-conn-more="context7"]')?.click();
    document.querySelector<HTMLElement>('[data-conn-test="context7"]')?.click(); await tick();
    expect([panel.querySelector('[data-conn-status]')?.textContent, installLines(report(test({ switched_off: true })))]).toEqual(['Context7 did not connect and is still on. ' + NEEDS, [NEEDS, 'It is off until it connects.']]);
    expect(installLines(report(test({ code: 'hx.connectors.timed_out', needs: [] })))).toContain('Wait a moment, then test this connector again.');
    kai.now = test({ code: null, needs: [], error: 'Connection closed by `hermes` gateway' });
    panel.querySelector<HTMLElement>('[data-conn-more="context7"]')?.click();
    document.querySelector<HTMLElement>('[data-conn-test="context7"]')?.click(); await tick();
    expect(panel.querySelector('[data-conn-status]')?.textContent, 'no cause: the plain sentence, the words in Diagnostics').toBe('Context7 did not connect and is still on.');
    expect(engineDetails().at(-1)?.detail).toBe('Connection closed by `hermes` gateway');
    const blocked = { ...report(null), steps: [{ id: 'test', title: 'Connection test', state: 'blocked', detail: 'mcp.servers.test: `hermes` refused', code: null }] } as unknown as ConnectorInstall;
    expect(installLines(blocked), 'a test the host could not run: its step\'s words stay out').toEqual(['It did not connect.', NOTE]);
  });
  it('an add there: held, the review folds to its answer with "Installing" under it; once installed the line goes and the result says the one sentence', async () => {
    setProvider(createMockProvider({ simulate: false })); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let installed: () => void = () => undefined;
    kai.done = test();
    kai.install = () => new Promise((r) => { installed = () => { kai.servers.push(row()); r(report(kai.done)); }; });
    const panel = document.createElement('div'); document.body.replaceChildren(panel);
    await mountConnectors(panel, { bridge: kai, notify: () => undefined, settle: 0 });
    panel.querySelector<HTMLElement>('[data-add-entry="context7"]')?.click(); await tick();
    await formsHost().submit('connector.catalog', { values: {}, secrets: {} }); await tick(30);
    panel.querySelector('[data-hold]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true, cancelable: true }));
    const folded = (): Element | null => panel.querySelector('[data-form-row]'), wait = (): Element | null => panel.querySelector('[data-add-wait]');
    await vi.waitFor(() => { expect(folded()).toBeTruthy(); });
    expect([folded()?.textContent?.includes('You chose to add Context7'), folded()?.querySelector('[data-kit~="StatusWord"]')?.textContent, wait()?.textContent?.includes('Installing'), !!panel.querySelector('[data-hold], [aria-busy="true"]')],
      'answered at once, its status line under it, nothing busy left').toEqual([true, 'adding', true, false]);
    expect((folded() as Element).compareDocumentPosition(wait() as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    installed();
    await vi.waitFor(() => { expect(panel.textContent).toContain('Context7 did not connect'); });
    const text = panel.textContent ?? '';
    expect([wait(), folded()?.querySelector('[data-kit~="StatusWord"]')?.textContent, text.split(NEEDS).length - 1, /hermes|lazy install/i.test(text)], 'no line left, the one sentence once, no engine words').toEqual([null, 'not connected', 1, false]);
    kai.now = test({ ok: true, error: null, code: null, needs: [], tools: [{ name: 'resolve-library-id', description: '' }] });
    [...panel.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes('Test again'))?.click();
    await vi.waitFor(() => { expect(panel.textContent, 'Test again there switches it on').toContain('Context7 is ready'); });
    expect(engineDetails().some((d) => d.detail === NPM), 'the engine\'s words kept for Diagnostics').toBe(true);
  });
  it('switching one on that does not connect leaves it off and says why; the collection\'s own name stands on its row', async () => {
    setProvider(createMockProvider({ simulate: false })); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    kai.servers = [row({ enabled: false, status: 'disabled' })];
    const panel = document.createElement('div'), notices: string[] = []; document.body.replaceChildren(panel);
    await mountConnectors(panel, { bridge: kai, notify: (t) => { notices.push(t); }, settle: 0 });
    const r = panel.querySelector('[data-conn-row="context7"]');
    expect([r?.textContent?.includes('Context7'), r?.textContent?.includes('@upstash'), r?.querySelector('[role="switch"]')?.getAttribute('aria-label')]).toEqual([true, false, 'Context7 is off']);
    panel.querySelector<HTMLButtonElement>('[data-conn-switch]')?.click();
    const status = (): string | null | undefined => panel.querySelector('[data-conn-status]')?.textContent;
    expect(status()).toBe('Testing Context7…');
    await tick();
    expect([status(), panel.querySelector('[data-conn-switch]')?.getAttribute('aria-checked'), notices]).toEqual(['Context7 is off: ' + NEEDS, 'false', []]);
  });
});
