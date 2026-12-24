import { expect, it, vi } from 'vitest';
import { installOrbRuntime } from './orb-runtime';

it('a build that names its members otherwise is left as it draws, and the log says so', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  class Other extends HTMLElement { _refit(): void { } _update(): void { } }
  customElements.define('orb-avatar', Other);
  const before = Other.prototype._update;
  expect(installOrbRuntime()).toBe(false);
  expect(Other.prototype._update).toBe(before);
  expect(warn).toHaveBeenCalled();
});
