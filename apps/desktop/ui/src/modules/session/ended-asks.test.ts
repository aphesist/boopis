// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import type { AgentTurn, ConversationEvent, DataProvider, FormSpec } from '../../data';
import { resetBus } from '../../core/bus';
import { registered } from '../../core/registry';
import { state } from '../../core/state';
import '../cards';
import './index';

const CHANGE: FormSpec = { id: 'f', kind: 'permission', title: 'Change a.py?', file: 'a.py', schema: { properties: { choice: { type: 'string', enum: ['once', 'session'] } } }, about: { files: [{ path: 'a.py', state: 'changed', rows: [['+', 1, 'new line']], add: 1, del: 0 }] } };
const SHIP: FormSpec = { id: 'f', kind: 'approval', title: 'Deploy to staging?', schema: {} };
const when = new Date(2026, 0, 1, 9, 5).getTime();
const cancel = vi.fn(() => Promise.resolve());
let ev = emitter<ConversationEvent>();

function draw(form: FormSpec): void {
  const base = createMockProvider({ simulate: false });
  ev = emitter<ConversationEvent>();
  const turn: AgentTurn = { id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Handed over.'], bullets: [], status: 'done', forms: [form] };
  setProvider({ ...base, details: { ...base.details, todos: store([]) }, forms: { ...base.forms, cancel }, sessions: { ...base.sessions, draft: () => '', list: store([{ id: 's1', project: 'b', title: 'one', when: 'now' }]), conversation: () => ({ snapshot: () => ({ turns: [turn] }), subscribe: (fn: (e: ConversationEvent) => void) => ev.subscribe(fn) }) } } as unknown as DataProvider);
  document.body.innerHTML = '<div id="hx-list-session"></div><div id="hx-view-session"></div><div id="hx-sr"></div>';
  Object.assign(state, { tab: 'session' });
  registered('session')?.mount(document.getElementById('hx-view-session') as HTMLElement);
}
const row = (): HTMLElement => document.querySelector('[data-form-id="f"]') as HTMLElement;
async function press(): Promise<void> {
  for (const key of ['Escape', 'x']) {
    const at = row().querySelector<HTMLElement>('button') ?? row();
    at.focus();
    at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await new Promise((r) => { setTimeout(r, 0); });
  }
}
beforeEach(() => {
  resetBus(); cancel.mockClear();
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe(): void { return; } unobserve(): void { return; } disconnect(): void { return; } };
  Element.prototype.scrollIntoView = (): void => undefined;
});

describe('no key changes how a question ended', () => {
  const ends: ReadonlyArray<readonly [what: string, form: FormSpec, says: string]> = [
    ['allowed once', { ...CHANGE, resolved: 'submitted', ended: { choice: 'once', when } }, 'Allowed once 09:05'],
    ['allowed for the session', { ...CHANGE, resolved: 'submitted', ended: { choice: 'session', when } }, 'Allowed for this session 09:05'],
    ['denied', { ...CHANGE, resolved: 'cancelled', ended: { when } }, 'Denied 09:05'],
    ['not answered', { ...CHANGE, resolved: 'expired', ended: { when } }, 'No answer 09:05'],
    ['stopped', { ...CHANGE, resolved: 'expired', ended: { stopped: true, when } }, 'Stopped 09:05'],
    ['an approval given', { ...SHIP, resolved: 'submitted' }, 'approved'],
    ['an approval refused', { ...SHIP, resolved: 'cancelled' }, 'denied']
  ];
  for (const [what, form, says] of ends) {
    it(what, async () => {
      draw(form);
      expect(row().textContent).toContain(says);
      const was = row().textContent;
      await press();
      expect(row().textContent).toBe(was);
      expect(cancel).not.toHaveBeenCalled();
    });
  }
  for (const [status, says] of [['submitted', 'Allowed once'], ['cancelled', 'Denied'], ['expired', 'No answer']] as const) {
    it('ended while it was on screen: ' + status, async () => {
      draw({ ...CHANGE, id: 'f' });
      ev.emit({ type: 'form-resolved', turnId: 'a1', formId: 'f', status });
      expect(row().textContent).toContain(says);
      const was = row().textContent;
      await press();
      expect(row().textContent).toBe(was);
      expect(cancel).not.toHaveBeenCalled();
    });
  }
});

it('while it is open, Escape denies it', async () => {
  draw({ ...CHANGE, id: 'f-open' });
  const open = document.querySelector('[data-form-id="f-open"]') as HTMLElement;
  open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(cancel).toHaveBeenCalledOnce();
});
