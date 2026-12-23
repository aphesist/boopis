// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { setProvider } from '../data';
import { createMockProvider } from '../data/mock-provider';
import type { ConnectorInfo, ConnectorsBridge, ConnectorTest } from './connectors-bridge';
import { mountConnectors } from './connectors';

const INFO: ConnectorInfo = { name: 'fakemcp', transport: 'stdio', url: null, command: 'python3', args: ['server.py'], env: [], auth: null, oauth_tokens_present: null, enabled: false, plugin: null, status: 'configured', tools: null, needs_auth: false, secrets: [] };
const FAILED = { ok: false, tools: [], error: 'x', prompts: null, resources: null, oauth_needed: false, signin_needed: false, code: null, needs: [] } as unknown as ConnectorTest;
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 20); });

describe('a connector that is being tested', () => {
  it('says so, and never stands on beside "off": a press meanwhile changes nothing', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    setProvider(createMockProvider({ simulate: false }));
    const asked: string[] = [];
    let answer: (t: ConnectorTest) => void = () => undefined;
    const wait = (what: string) => (): Promise<ConnectorTest> => { asked.push(what); return new Promise((r) => { answer = r; }); };
    const bridge = { catalog: () => Promise.resolve([]), list: () => Promise.resolve([INFO]), test: wait('test'), setEnabled: wait('enable') } as unknown as ConnectorsBridge;
    const panel = document.createElement('div'); document.body.append(panel);
    await mountConnectors(panel, { bridge, notify: () => undefined, settle: 0 });
    const row = (): unknown[] => [panel.querySelector('[data-conn-row] [data-kit~="StatusWord"]')?.textContent, panel.querySelector('[data-conn-switch]')?.getAttribute('aria-checked'), panel.querySelector('[data-conn-status]')?.textContent];
    const press = (): void => { panel.querySelector<HTMLElement>('[data-conn-switch]')?.click(); };
    panel.querySelector<HTMLElement>('[data-conn-more]')?.click(); document.querySelector<HTMLElement>('[data-conn-test]')?.click(); await tick();
    expect(row()).toEqual(['testing', 'false', 'Testing fakemcp…']);
    press(); await tick();
    expect([row(), asked], 'pressed while its test runs').toEqual([['testing', 'false', 'Testing fakemcp…'], ['test']]);
    answer(FAILED); await tick();
    expect(row()).toEqual(['off', 'false', 'fakemcp did not connect and is off.']);
    press(); await tick();
    expect(row(), 'switched on: tested first').toEqual(['testing', 'false', 'Testing fakemcp…']);
    answer(FAILED); await tick();
    expect(row().slice(0, 2), 'refused').toEqual(['off', 'false']);
  });
});
