import fixtureFile from '../../../../../../shared/data/store.fixtures.json';
import { createMockStore } from '../../../data/mock-store';
import type { MockStoreOptions } from '../../../data/mock-store';
import type { DataProvider } from '../../../data/provider';
import type { StoreItem, StoreKind } from '../../../data/types';
import type { AppCtx, State, Story } from '../../types';
import { recommendedItems } from './recommended-items';
import { connectorItems } from './connector-items';

const BOARD = { url: '/__boards/screen.html?s=store', note: 'board 15 (v7/15-store-*.jpg): the Store\'s front page; the other screens are composed from the kit' };
const FX = (fixtureFile as unknown as { items: StoreItem[] }).items;

const HUB_DOWN = 'This source is read once the engine has started.';
const REG_DOWN = 'Could not reach registry.modelcontextprotocol.io. Check the connection or proxy, then read the sources again.';
const PROXY_PAGE = 'example.com answered with something that is not its list (a proxy or a sign-in page can do that). Check the connection or proxy, then read it again.';
const NEVER = { ms: Number.POSITIVE_INFINITY };

const LONG = 'A connector with an extremely long name that goes on and on without a sensible place to stop, ending in a_very_long_unbroken_identifier_that_must_not_push_the_row_wider_than_the_dialog';
const NAMES = [
  'PostgreSQL schema explorer', 'Release notes from merged pull requests', 'Calendar and meeting notes', 'Spreadsheet formulas, explained',
  'Kubernetes cluster status', 'Accessibility audit for web pages', 'Invoice reader', 'Terraform plan review', 'Design tokens sync',
  'Customer support macros', 'Log search across services', 'SQL query review', 'Changelog writer', 'Incident timeline', 'Dependency upgrade helper',
  'Translation memory', 'Image alt-text writer', 'Test flake hunter', 'API contract checker', 'Meeting summariser'
];
const PUBLISHERS = ['Example Org', 'Northwind Labs', 'Acme Tools', 'example-org'];
const KINDS: readonly StoreKind[] = ['connector', 'skill', 'plugin', 'mod', 'engine-plugin'];
const SOURCE_OF: Readonly<Record<StoreKind, string>> = { connector: 'mcp-registry', skill: 'skills-hub', plugin: 'anthropic', mod: 'local', 'engine-plugin': 'engine-plugins' };

function manyItems(now: number): StoreItem[] {
  const base = FX.find((i) => i.id === 'mcp-registry:com.example/tickets') ?? FX[0]!;
  return Array.from({ length: 40 }, (_, n): StoreItem => {
    const kind = KINDS[n % KINDS.length]!;
    const source = SOURCE_OF[kind];
    const tmpl = FX.find((i) => i.kind === kind && i.pinned && !i.removed) ?? base;
    const item = structuredClone(tmpl);
    const title = n === 0 ? LONG : NAMES[n % NAMES.length]! + (n >= NAMES.length ? ' (second edition)' : '');
    return {
      ...item, id: `${source}:lab/item-${n}`, source, title, tier: kind === 'connector' || kind === 'mod' ? 'not-reviewed' : 'verified',
      publisher: n % 7 === 3 ? 'A publisher whose name is also far too long to fit on one line of the row at a narrow width' : PUBLISHERS[n % PUBLISHERS.length]!,
      hosts: item.hosts.basis === 'verified' ? { ...item.hosts, basis: 'declared' } : item.hosts, verified: null,
      summary: n % 5 === 1 ? 'A summary long enough to wrap over several lines of the row at every width, with a path like ~/projects/a-very-long-folder-name/and/deeper/still and no break in it.' : tmpl.summary,
      provenance: { ...item.provenance, source, last_updated: new Date(now - 3 * 3600_000).toISOString() }
    };
  });
}

const withStore = (o: MockStoreOptions = {}) => (p: DataProvider): DataProvider => ({ ...p, store: createMockStore({ now: () => Date.now(), extraItems: [...manyItems(Date.now()), ...recommendedItems(), ...connectorItems()], ...o }) });

const until = async (c: AppCtx, ok: () => boolean, ms = 5000): Promise<void> => { for (let t = 0; t < ms && !ok(); t += 50) await c.wait(50); };
const open = async (c: AppCtx): Promise<void> => {
  document.body.focus(); await c.key('S', { ctrlKey: true, shiftKey: true });
  await until(c, () => !!document.querySelector('#hx-store [data-store-status]') && !!document.querySelector('#hx-store [data-store-open], #hx-store .k7-empty'));
  await c.wait(400);
};
const tab = async (c: AppCtx, value: 'installed' | 'sources'): Promise<void> => {
  await c.click('#hx-store [data-store-go="installed"]'); await c.wait(400);
  if (value === 'sources') { await c.click('#hx-store [data-store-go="sources"]'); await c.wait(400); }
};
const WIDE_CLOSE = { concentric: 'board 15 draws the ghost close 10 in from the 14 corner (kit.css .d-close): REPASS rule 7' };
const st = (tags: State['tags'], o: MockStoreOptions | null, setup: (c: AppCtx) => Promise<void>, extra: Partial<State> = {}): State =>
  ({ tags, app: { provider: { patch: withStore(o ?? {}) }, setup }, allow: WIDE_CLOSE, ...extra });

const everySource: MockStoreOptions = { start: 'unread', reads: { 'skills-hub': { error: HUB_DOWN }, anthropic: { error: PROXY_PAGE } } };
const addLong = async (c: AppCtx): Promise<void> => {
  const s = c.hx.data().store;
  await s.addSource({ url: 'https://example.com/plugins/a-marketplace-with-a-long-name/and-a-folder-with-an-even-longer-name-and-no-spaces' });
  await s.setSourceEnabled('engine-plugins', false);
};

const dialog: Story = {
  id: 'store/dialog', title: 'Store: the dialog', area: 'store', kind: 'surface', covers: ['surface:store-dialog'], scope: '#hx-store', board: BOARD,
  states: {
    'browse (the front page)': st(['typical'], null, open),
    'browse, many items': st(['many', 'scroll'], null, async (c) => {
      await open(c);
      await until(c, () => !!document.querySelector('#hx-store [data-store-more]'));
      const body = c.$('#hx-store-body'); body.scrollTop = body.scrollHeight; await c.wait(300);
    }),
    'browse, connectors': st(['variant'], null, async (c) => { await open(c); await c.click('#hx-store [data-kit~="Chip"][data-value="connector"]'); await c.wait(400); }),
    'browse, long names': st(['long'], null, async (c) => {
      await open(c);
      const q = c.$('#hx-store-q') as HTMLInputElement;
      q.value = 'long name'; q.dispatchEvent(new Event('input', { bubbles: true })); await c.wait(500);
    }),
    'browse, the sources being read': st(['loading'], { start: 'unread', reads: { 'engine-plugins': NEVER } }, open),
    'browse, sources that could not be read': st(['error'], { start: 'unread', reads: { 'skills-hub': { error: HUB_DOWN }, 'mcp-registry': { error: REG_DOWN } } }, open),
    'browse, the sources being read, one by one': st(['loading', 'many'], { start: 'unread', reads: { 'engine-plugins': { ms: 10 }, 'skills-hub': NEVER } }, open),
    'browse, the list is out of date and says why': st(['error', 'long'], { start: 'unread', reads: { 'skills-hub': { error: HUB_DOWN }, anthropic: { error: PROXY_PAGE }, 'mcp-registry': { error: REG_DOWN } } }, open),
    'browse, up to date after a read': st(['typical'], { start: 'unread', reads: {} }, open),
    sources: st(['variant'], null, async (c) => { await open(c); await tab(c, 'sources'); }),
    'sources, being read': st(['loading'], { start: 'unread', reads: { 'engine-plugins': NEVER } }, async (c) => { await open(c); await tab(c, 'sources'); }),
    'sources, every state': st(['error', 'long'], everySource, async (c) => { await addLong(c); await open(c); await tab(c, 'sources'); }),
    'an item\'s page': st(['variant'], null, async (c) => { await open(c); await c.click('#hx-store [data-store-open="mcp-registry:lab/item-0"]'); await c.wait(400); }),
    'the review card': st(['open'], null, async (c) => {
      await open(c); await c.click('#hx-store [data-store-open="mcp-registry:lab/item-0"]'); await c.wait(400);
      await c.click('#hx-store [data-store-review]'); await c.wait(600);
    })
  }
};

export default dialog;
