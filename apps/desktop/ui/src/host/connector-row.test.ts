// @vitest-environment jsdom
/* The first run's store row against a fake host per profile, in the host's shapes: the add goes to the bots the row names, once made;
   the row then says what the connection test found; the state read back is each bot's own list. */
import { beforeEach, describe, expect, it } from 'vitest';
import { formsHost, useFormsHost } from '../modules/cards/forms-host';
import { connectorAdder, connectorState } from './connector-add';
import type { ConnectorInfo, ConnectorInstall, ConnectorTest, ConnectorsBridge } from './connectors-bridge';

/* the host's rows for Context7 on a computer without npm (the owner's test box, build 14): installed, its test failed */
const NPM = 'npm: not installed and lazy installs are disabled: node, npm — enable security.allow_lazy_installs or run `hermes pm install`';
const row = (o: Partial<ConnectorInfo> = {}): ConnectorInfo => ({ name: 'context7', transport: 'stdio', url: null, command: 'npx', args: ['-y', '@upstash/context7-mcp@4.7.3'], env: [], auth: null, oauth_tokens_present: null, enabled: true, plugin: null, status: 'failed', tools: null, needs_auth: false, secrets: [], ...o });
const test = (o: Partial<ConnectorTest> = {}): ConnectorTest => ({ ok: false, tools: [], error: NPM, prompts: null, resources: null, oauth_needed: false, signin_needed: false, ...o }) as ConnectorTest;
const report = (t: ConnectorTest | null): ConnectorInstall => ({ name: 'context7', steps: [{ id: 'add', title: 'Added', state: 'done', detail: 'as context7', code: null }], test: t, signin_needed: false, restarted: false, restart_pending: false, notes: [] }) as unknown as ConnectorInstall;
const form = (id: string, hold: boolean) => ({ form_id: id, kind: 'connector', title: 'Context7', body: '', sensitive: false, origin: 'host', schema: { type: 'object', properties: {}, required: [] }, submit: { label: hold ? 'Install' : 'Review', hold }, cancel: { label: 'Not now' }, diff: [], contents: [], pinned: null, effect: null }) as never;

interface Fake extends ConnectorsBridge { installs: string[]; tests: string[]; servers: ConnectorInfo[]; done: ConnectorTest | null; now: ConnectorTest }
function fake(): Fake {
  const f: Fake = {
    installs: [], tests: [], servers: [], done: test({ ok: true, error: null, tools: [{ name: 'resolve-library-id', description: '' }] }), now: test(),
    catalog: () => Promise.resolve([{ id: 'context7', name: 'Context7', publisher: 'Upstash', description: 'Docs.', license: 'MIT', verified: '2026-11-19', variants: [{ id: 'local', label: 'Local', summary: 'Runs here.', reaches: 'context7.com', pinned: '@upstash/context7-mcp@4.7.3', default: true }] }] as never),
    inputs: () => Promise.resolve(form('connector.catalog', false)),
    review: () => Promise.resolve({ name: 'context7', plan_hash: 'h-context7', form: form('connector.review', true) } as never),
    install: (_r, hash) => { f.installs.push(hash); f.servers.push(row()); return Promise.resolve(report(f.done)); },
    list: () => Promise.resolve(f.servers),
    test: (name) => { f.tests.push(name); return Promise.resolve(f.now); },
    setEnabled: () => Promise.resolve(), remove: () => Promise.reject(new Error('not used')), signin: () => Promise.reject(new Error('not used')),
    cancelSignin: () => Promise.resolve(), login: () => Promise.reject(new Error('not used'))
  };
  return f;
}
const tick = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms));
let main: Fake, kai: Fake;
const bridges = (p: string | null): ConnectorsBridge => (p === 'kai' ? kai : main);
/** the add, its forms answered as a person would; `made` resolves once the bots are made */
async function addFor(made: Promise<readonly string[]>): Promise<Awaited<ReturnType<ReturnType<typeof connectorAdder>>>> {
  const run = connectorAdder(bridges, 0)('context7', { show: () => undefined, choose: () => Promise.resolve(null), ready: () => made });
  await tick(); await formsHost().submit('connector.catalog', { values: {}, secrets: {} });
  await tick(); void formsHost().submit('connector.review', { values: {}, secrets: {} });
  return run;
}
beforeEach(() => { main = fake(); kai = fake(); useFormsHost(null); });

describe('the store row\'s add, for the bots it names', () => {
  it('waits for kai to be made, then installs into kai\'s own profile and never the main one', async () => {
    let made = (_ids: readonly string[]): void => undefined;
    const end = addFor(new Promise((r) => { made = r; }));
    await tick(30);
    expect(kai.installs, 'nothing before kai is made').toEqual([]);
    made(['kai']);
    expect(await end).toEqual({ state: 'added' });
    expect([kai.installs, main.installs]).toEqual([['h-context7'], []]);
  });
  it('added but not connecting is no "added": the test\'s reason in a sentence (the engine\'s own words kept out), and what to do', async () => {
    kai.done = test();
    expect(await addFor(Promise.resolve(['kai']))).toEqual({ state: 'added', broken: 'It did not connect. Test it again or remove it in Settings, Connectors, for kai.' });
    kai = fake(); kai.done = test({ error: 'Connection refused. Retried 3 times.' });
    expect((await addFor(Promise.resolve(['kai']))).broken).toBe('It did not connect: Connection refused. Test it again or remove it in Settings, Connectors, for kai.');
    kai = fake(); kai.done = null; kai.now = test({ ok: true, error: null });
    expect(await addFor(Promise.resolve(['kai'])), 'no test in the report: the same test Settings runs').toEqual({ state: 'added' });
    expect(kai.tests).toEqual(['context7']);
  });
});

describe('the row read back, from each bot\'s own list', () => {
  it('kai lacks it (though the main profile has it): not there; failed: the test says why; connected: added', async () => {
    const state = connectorState(bridges);
    main.servers = [row({ status: 'connected' })];
    expect(await state('context7', ['kai'])).toBeNull();
    kai.servers = [row()];
    expect(await state('context7', ['kai'])).toEqual({ broken: 'It did not connect. Test it again or remove it in Settings, Connectors, for kai.' });
    kai.servers = [row({ status: 'connected', tools: 2 })];
    expect(await state('context7', ['kai'])).toEqual({});
    kai.servers = [row({ status: 'connected', auth: 'oauth', oauth_tokens_present: false })];
    expect(await state('context7', ['kai'])).toEqual({ signin: true });
  });
});
