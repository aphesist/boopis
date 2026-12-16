// @vitest-environment jsdom
/* The store row's Add asks which way to run as the chat asks (each way's words whole, never cut), and says adding only once the add runs. */
import { describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { AddConnector } from '../../data/places';
import { addInChat, drawRowWith } from './add-step';
import { S } from './chat-state';
import { writeLedger } from './ledger';
import { liveIntoView } from './thread-view';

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

describe('scene: what the person still has to use comes into view', () => {
  const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 400, width: 400, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  it('the team\'s hold, scrolled out above by the add\'s tall card, glides back into view; one in view stays where it is', () => {
    const sc = document.createElement('div'), x = document.createElement('div'), hold = document.createElement('button');
    sc.className = 'bt-scroll'; hold.setAttribute('data-hold', ''); x.append(hold); sc.append(x); document.body.replaceChildren(sc);
    let top = 500;
    Object.defineProperty(sc, 'scrollTop', { get: () => top, set: (v: number) => { top = v; } });
    sc.getBoundingClientRect = () => rect(0, 600);
    hold.getBoundingClientRect = () => rect(-300, -260);
    liveIntoView(x);
    expect(top, 'up by what hides it, and a margin').toBe(184);
    hold.getBoundingClientRect = () => rect(200, 240);
    liveIntoView(x);
    expect(top).toBe(184);
  });
});
