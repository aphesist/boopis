import { describe, expect, it } from 'vitest';
import { OWN_SETTINGS, tierOf } from './bot-catalog';

describe('a new bot', () => {
  it('is ungoverned and has no spending cap until its owner sets one', () => { expect(OWN_SETTINGS).toMatchObject({ gov: 'ungoverned', cap: '' }); });
  it('asks wherever its record does not say, or says something unknown', () => { expect([undefined, null, 'later', true].map(tierOf)).toEqual(['ask', 'ask', 'ask', 'ask']); });
});
