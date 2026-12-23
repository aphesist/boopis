import { expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { Conversation, ConversationEvent, Turn } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import { mountView } from './conversation';

it('Retry on a cut-off turn sends that turn\'s message, not the last one', () => {
  const sent: string[] = [], base = createMockProvider({ simulate: false }), ev = emitter<ConversationEvent>();
  const you = (id: string, text: string): Turn => ({ id, role: 'user', at: '', text });
  const answer = (id: string): Turn => ({ id, role: 'assistant', model: '', time: '1s', cost: '', stepCount: 0, steps: [], paragraphs: ['ok'], bullets: [], status: 'done' });
  const turns = [you('u1', 'the long one'), answer('a1'), you('u2', 'another'), answer('a2')];
  setProvider({ ...base, sessions: { ...base.sessions, list: store([{ id: 's1', project: '', title: 'x', when: '' }]), draft: () => '',
    conversation: () => ({ snapshot: (): Conversation => ({ turns, lines: [{ kind: 'failed', id: 'l1', afterTurn: 'a1', text: 'cut off', action: 'retry' }] }), subscribe: (fn) => ev.subscribe(fn) }),
    send: (_id, text) => { sent.push(text); } } });
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  document.body.innerHTML = '<div id="v"></div>';
  mountView(document.getElementById('v') as HTMLElement);
  document.querySelector<HTMLElement>('[data-line-id="l1"] [data-line]')?.click();
  expect(sent).toEqual(['the long one']);
});
