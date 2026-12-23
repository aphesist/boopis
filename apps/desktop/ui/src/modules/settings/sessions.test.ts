// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { sessionsPage } from './sessions';

const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

it('a project with damaged choices is chosen for with one press, and has its switch again after it', async () => {
  const p = createMockProvider(), calls: unknown[] = [];
  const policy = { project: '/w', governed: false, explicit: null, effective: true };
  setProvider({
    ...p, details: { ...p.details, environment: store({ ...p.details.environment.get(), cwd: '/w' }) },
    store: { ...p.store, projectPolicy: () => Promise.resolve({ ...policy, unreadable: true }), setProjectPolicy: (project: string, want: boolean) => { calls.push([project, want]); return Promise.resolve({ ...policy, explicit: want, effective: want }); } }
  });
  const { el } = sessionsPage();
  document.body.append(el);
  await tick();
  el.querySelector('[data-scope]')?.dispatchEvent(new CustomEvent('ui:change', { detail: { value: 'project' }, bubbles: true }));
  expect(el.textContent).toContain('Saved choices were damaged, choose for this project.');
  el.querySelector<HTMLElement>('[data-policy-choice="off"]')?.click();
  await tick();
  expect(calls).toEqual([['/w', true]]);
  expect(el.querySelector('[data-policy-choice]')).toBeNull();
  expect(el.querySelector('[data-set="policy"]')).not.toBeNull();
});
