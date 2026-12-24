import { describe, expect, it } from 'vitest';
import { createMockStore } from '../data/mock-store';
import { neutralItem, neutralStore } from './neutral-store';
import { connectorItems } from './stories/store/connector-items';
import { recommendedItems } from './stories/store/recommended-items';

const CODE_HOST = /(?<!api\.)github\.com|gitlab\.com|githubusercontent|registry\.modelcontextprotocol\.io/i;
const everything = [...connectorItems(), ...recommendedItems()];

describe('the store as the stories draw it', () => {
  it('names no repository address, in an item, a source or a review (the host a key is for may stay)', async () => {
    const s = neutralStore(createMockStore({ extraItems: everything }));
    const page = await s.browse({}, null), one = page.items[0];
    const shown = [page, await s.search('git', {}, null), s.sources.get(), one ? await s.detail(one.id) : null, one ? await s.review(one.id, { level: 'bot', bot: 'kai' }) : null];
    expect(JSON.stringify(everything), 'the real lists do carry them').toMatch(CODE_HOST);
    for (const x of shown) expect(JSON.stringify(x)).not.toMatch(CODE_HOST);
  });
  it('shows an example publisher where a person published, and a company by its name', () => {
    const base = everything[0]!, by = (publisher: string): string => neutralItem({ ...base, publisher }).publisher;
    for (const name of ['Some Person', 'Some Other Person']) expect(by(name)).not.toMatch(/Some|Person/);
    for (const name of ['Example Labs', 'GitHub']) expect(by(name)).toBe(name);
  });
});
