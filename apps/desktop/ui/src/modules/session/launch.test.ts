import { expect, it } from 'vitest';
import { setProvider } from '../../data';
import type { ModelChoice } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { launchView } from './launch';

const shown = (choices: Partial<ModelChoice>[], model = '', smart = false): string | null => {
  const base = createMockProvider({ simulate: false });
  setProvider({ ...base, details: { ...base.details, choices: store(choices as ModelChoice[]), governance: store({ ...base.details.governance.get(), model, smart }) } });
  return launchView().model;
};

it('names a model only when one is set up', () => {
  const ambient = { value: 'bedrock/x', provider: 'bedrock', model: 'x', providerName: 'Bedrock' }, tier = { ...ambient, tier: 0, tierName: 'opus' };
  expect(shown([])).toBeNull();
  expect(shown([ambient])).toBeNull();
  expect(shown([tier])).toBe('Smart');
  expect(shown([ambient], 'bedrock/x')).toBe('bedrock/x');
  expect(shown([ambient], '', true)).toBe('Smart');
});
