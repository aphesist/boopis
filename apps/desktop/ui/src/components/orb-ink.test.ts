import { describe, expect, it } from 'vitest';
import { orbHtml } from './orb';

describe('the boopis bot is drawn in the theme\'s ink wherever it stands (QA W1-02)', () => {
  const bot = (id: string, color: string) => ({ id, name: id, shape: 'circle', color, state: 'idle' as const });
  it('takes the ink and the squircle, whatever colour is stored', () => {
    const h = orbHtml(bot('boopis', '#1d1d1f'), { size: 24 });
    expect(h).toContain('color="var(--text-strong)"');
    expect(h).toContain('shape="squircle"');
    expect(h).toContain('data-ink');
  });
  it('leaves every other bot its own look', () => {
    const h = orbHtml(bot('kai', '#3ecf8e'), { size: 24 });
    expect(h).toContain('color="#3ecf8e"');
    expect(h).not.toContain('data-ink');
  });
});
