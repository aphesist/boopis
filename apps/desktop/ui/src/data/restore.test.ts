import { describe, expect, it } from 'vitest';
import type { BotsSource } from './provider';
import { restoreBot, restoredWords } from './restore';

const source = (restore: (id: string) => Promise<void>): BotsSource => ({ archived: { get: () => [{ id: 'archived--nina', was: 'nina' }] }, restore } as unknown as BotsSource);

describe('bringing an archived bot back', () => {
  it('says the name it came back under', async () => {
    const r = await restoreBot(source(() => Promise.resolve()), 'archived--nina');
    expect(r).toEqual({ ok: true, name: 'nina' });
    expect(restoredWords(r)).toContain('nina');
  });
  it('a refusal is said with its reason, never as a bot restored', async () => {
    const r = await restoreBot(source(() => Promise.reject(new Error('that name is in use'))), 'archived--nina');
    expect(r).toMatchObject({ ok: false, name: 'nina' });
    expect(restoredWords(r)).toContain('that name is in use');
  });
});
