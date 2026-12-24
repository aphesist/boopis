// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { engineWordsIn } from '../core/engine-words';
import { formsHost, useFormsHost } from '../modules/cards/forms-host';
import { setProvider } from '../data';
import { createMockProvider } from '../data/mock-provider';
import { click, fake, info, mount, tick } from '../test/connectors/testing';
import { describeConnector, mountConnectors } from './connectors';

beforeEach(() => { document.body.replaceChildren(); setProvider(createMockProvider({ simulate: false })); useFormsHost(null); });

describe('what the page says that is not boopis\'s own', () => {
  it('a connector keeps its own name, whatever it says, and nothing else on the page names the engine', async () => {
    const f = fake([info({ name: 'hermes-notes' })]), base = f.catalog;
    f.catalog = async () => (await base()).map((c) => ({ ...c, id: 'hermes-mail', name: 'Hermes Mail', publisher: 'Hermes' }));
    const { panel } = await mount(f);
    expect(panel.textContent).toContain('hermes-notes');
    expect(panel.textContent).toContain('Hermes Mail');
    expect(engineWordsIn(panel)).toEqual([]);
  });
  it('a removal is said in one sentence: the host\'s notes are not in it', async () => {
    const f = fake([info()]), { panel, notices } = await mount(f);
    click(panel, '[data-conn-remove="fakemcp"]');
    await tick();
    await formsHost().submit('connector.remove.fakemcp', { values: {}, secrets: {} } as never);
    expect(notices).toHaveLength(1);
    expect(notices[0]).not.toContain('Open sessions keep their tools.');
  });
  it('the choice of a bot is drawn only where each bot can be reached', async () => {
    const panel = document.createElement('div'), bots = (): { id: string; name: string }[] => [{ id: 'kai', name: 'Kai' }];
    document.body.append(panel);
    await mountConnectors(panel, { bridge: fake(), notify: () => undefined, settle: 0, bots });
    expect(panel.querySelector('#hx-conn-for')).toBeNull();
    const there = document.createElement('div');
    document.body.append(there);
    await mountConnectors(there, { bridge: fake(), notify: () => undefined, settle: 0, bots, bridgeFor: () => fake() });
    expect(there.querySelector('#hx-conn-for')).not.toBeNull();
  });
  it('how many tools it has is said only when the engine said it', () => {
    expect(describeConnector(info({ tools: null })).word).toBe(describeConnector(info({ tools: undefined } as never)).word);
    expect(describeConnector(info({ tools: null })).word).not.toMatch(/tool|null/);
    expect(describeConnector(info({ tools: 0 })).word).toContain('0 tools');
  });
  it('the list read again leaves the focus on the control it was on', async () => {
    const panel = document.createElement('div');
    document.body.append(panel);
    const page = await mountConnectors(panel, { bridge: fake([info(), info({ name: 'other' })]), notify: () => undefined, settle: 0 });
    const at = (): HTMLElement | null => panel.querySelector('[data-conn-switch="other"]');
    const was = at();
    was?.focus();
    await page.refresh();
    expect(at()).not.toBe(was);
    expect(document.activeElement).toBe(at());
  });
});
