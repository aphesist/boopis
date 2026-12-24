// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { register } from '../../core/registry';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boot } from './index';

it('an orb that never draws cannot hold the app back: it is waited for, then the app shows', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { return; } unobserve(): void { return; } disconnect(): void { return; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(join(__dirname, '..', '..', '..', 'index.html'), 'utf8'))?.[1]?.replace(/<script[\s\S]*?<\/script>/g, '') ?? '';
  setProvider(createMockProvider({ simulate: false }));
  register('dock', { mount: (host) => { const orb = Object.assign(document.createElement('orb-avatar'), { getBoundingClientRect: () => new DOMRect(0, 0, 40, 40) }); Object.defineProperties(orb, { offsetWidth: { value: 40 }, clientWidth: { value: 40 } }); host.append(orb); } });
  let ready = 0;
  on('hx:ready', () => { ready++; });
  boot();
  await vi.advanceTimersByTimeAsync(100);
  expect(ready).toBe(0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ready).toBe(1);
  vi.useRealTimers();
});
