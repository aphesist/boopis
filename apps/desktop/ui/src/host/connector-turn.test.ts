import { describe, expect, it, vi } from 'vitest';

/* The engine as build 17 met it: the probe that ends first stops the shared loop under another (`_stop_mcp_loop_if_idle`), which then
   fails in words naming no cause; a probe alone gets the host's report with the npm code it read from the words (why.rs). */
const engine = vi.hoisted(() => ({ running: 0, most: 0, tests: [] as string[] }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {},
  invoke: async (command: string, args?: Record<string, unknown>) => {
    const NPM = 'npm: not installed and lazy installs are disabled: node, npm — enable security.allow_lazy_installs or run `hermes pm install`';
    if (command === 'connector_catalog') return [{ id: 'context7', name: 'Context7', publisher: 'Upstash', description: 'Docs.', license: 'MIT', verified: '2026-11-19', variants: [] }];
    if (command === 'connector_list') return [{ name: 'context7', transport: 'stdio', url: null, command: 'npx', args: ['-y', '@upstash/context7-mcp@4.7.3'], env: [], auth: null, oauth_tokens_present: null, enabled: true, plugin: null, status: 'failed', tools: null, needs_auth: false, secrets: [] }];
    if (command !== 'connector_test') throw new Error('not used: ' + command);
    if (args?.['name'] === 'gone') throw { code: 'hx.connectors.not_found', message: 'There is no connector by that name.' };
    engine.tests.push(String(args?.['profile']));
    engine.running += 1; engine.most = Math.max(engine.most, engine.running);
    const alone = engine.running === 1;
    await new Promise((r) => setTimeout(r, alone ? 20 : 5));
    engine.running -= 1;
    return alone ? { ok: false, tools: [], error: NPM, prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: 'hx.connectors.program_missing', needs: ['npm', 'node'] }
      : { ok: false, tools: [], error: 'MCP event loop is not running', prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: null, needs: [] };
  }
}));

import { connectorState } from './connector-add';
import { tauriConnectorsBridge } from './connectors-bridge';

describe('a connector\'s tests, one at a time', () => {
  it('the part\'s read-back still running when Test again is pressed: each waits its turn, and both say the cause', async () => {
    const state = connectorState(tauriConnectorsBridge);
    const back = state('context7', ['kai']), again = state('context7', ['kai'], 'test');
    expect(await Promise.all([back, again])).toEqual([{ broken: 'It needs npm and node.' }, { broken: 'It needs npm and node.' }]);
    expect([engine.tests, engine.most], 'two probes of kai, never two at once').toEqual([['kai', 'kai'], 1]);
  });
  it('a test the host refused does not hold the next one back', async () => {
    const br = tauriConnectorsBridge('kai');
    const [gone, next] = [br.test('gone'), br.test('context7')];
    await expect(gone).rejects.toMatchObject({ code: 'hx.connectors.not_found' });
    await expect(next).resolves.toMatchObject({ code: 'hx.connectors.program_missing' });
  });
});
