// @vitest-environment jsdom
/* The store row's Add asks which way to run as the chat asks (each way's words whole, never cut), and says adding only once the add runs. */
import { describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { AddConnector } from '../../data/places';
import { addInChat, drawRowWith } from './add-step';
import { S } from './chat-state';
import { writeLedger } from './ledger';

const LONG = 'The npm package on your computer, run by boopis when a bot needs it. Reaches: the files you give it.';
describe('scene: the store row\'s Add in the chat', () => {
  it('asks the way in a card whose lines are never cut (OptionRows); adding only after a way is chosen; Not now puts it down', async () => {
    setProvider(createMockProvider()); writeLedger({ sessions: 'done', bots: 'todo' });
    let chosen: string | null = 'unset';
    const add: AddConnector = async (_id, steps) => { chosen = await steps.choose([{ label: 'Local', value: 'local', desc: LONG }, { label: 'Hosted', value: 'hosted', desc: 'Its maker runs it.' }]); if (!chosen) return { state: 'cancelled' }; steps.start?.(); return { state: 'added' }; };
    const after = document.createElement('div'); document.body.replaceChildren(after);
    const seen: string[] = [], busy = (): number => seen.filter((x) => x === 'busy').length;
    const off = drawRowWith(() => { seen.push(S.conn.state); });
    const offer = { id: 'context7', name: 'Context7', why: 'For kai\'s code work.', bots: ['kai'] };
    addInChat(add, offer, after);
    await vi.waitFor(() => { expect(document.querySelector('.hx-ob__flow [data-kit~="OptionRow"]')).toBeTruthy(); });
    expect(document.querySelector('.hx-ob__flow')?.textContent).toContain(LONG);
    expect(document.querySelector('.hx-ob__flow')?.textContent).toContain('Which way should Context7 run?');
    expect(seen, 'not adding while it asks').toEqual([]);
    document.querySelector<HTMLElement>('.hx-ob__flow [data-kit~="OptionRow"][data-value="local"]')?.click();
    await vi.waitFor(() => { expect(S.conn.state).toBe('added'); });
    expect([chosen, busy(), document.querySelector('.hx-ob__flow')]).toEqual(['local', 1, null]);
    addInChat(add, offer, after);
    await vi.waitFor(() => { expect(document.querySelector('.hx-ob__flow [data-kit~="OptionRow"]')).toBeTruthy(); });
    document.querySelector<HTMLElement>('.hx-ob__flow .k7-ask__answers [data-value=""]')?.click();
    await vi.waitFor(() => { expect(S.conn.state).toBe('idle'); });
    expect(busy()).toBe(1);
    off();
  });
});
