/* Settings › Models with the user's own agy program (ADR-0071): its row, the command it says and Check again where the host
   sends its state (Linux and macOS), and no row where it sends none (Windows). */
import { describe, expect, it } from 'vitest';
import { way } from '../data/providers';
import type { ProviderState } from './providers-bridge';
import { actionsFor, hintOf, plan } from './providers-view';

const detail = 'The agy program is not installed. Install it with `curl -fsSL https://antigravity.google/cli/install.sh | bash`, then sign in with `agy login` and choose Check again.';
const agy = (status: ProviderState['status']): ProviderState => ({ provider: 'google', way: 'google.cli', kind: 'signin', status, detail } as ProviderState);
const rowsOf = (states: ReadonlyMap<string, ProviderState>) => plan(states, 'all', '').main.flatMap((b) => b.rows).filter((r) => r.way.id === 'google.cli');

describe('Settings › Models: your own Antigravity program', () => {
  it('is listed under Google with the command and Check again where the host sends its state, and nowhere where it sends none', () => {
    const cli = way('google.cli');
    expect(cli?.way.label).toBe('Your own Antigravity program');
    const rows = rowsOf(new Map([['google.cli', agy('signed_out')]]));
    expect(rows.map((r) => r.entry.id)).toEqual(['google']);
    const row = rows[0];
    expect(row && hintOf(row.way, row.state)).toContain('curl -fsSL https://antigravity.google/cli/install.sh | bash');
    expect(row && actionsFor(row.way, row.state, true).map((a) => a.label)).toEqual(['Check again']);
    expect(row && actionsFor(row.way, { ...agy('connected'), detail: 'agy 1.5.31 is signed in.' }, true)).toEqual([]);
    expect(rowsOf(new Map()), 'Windows: no state, so no row').toEqual([]);
  });
});

describe('the Antigravity program\'s models, named for people', () => {
  it('names agy\'s ids by family and effort, and its plan under them', async () => {
    const { modelName, providerName } = await import('../components/model-name');
    expect(modelName('antigravity-agy/gemini-4-hydrogen-medium')).toBe('Gemini 4 Hydrogen Medium');
    expect(modelName('antigravity-agy/gemini-4-neon-xhigh')).toBe('Gemini 4 Neon XHigh');
    expect(modelName('antigravity-agy/claude-opus-5-5-high')).toBe('Claude Opus 5.5 High');
    expect(providerName('antigravity-agy')).toBe('Antigravity subscription');
  });
});
