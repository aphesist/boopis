// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepHeld, stage } from './stage';

beforeEach(() => { vi.useFakeTimers(); Element.prototype.animate = function () { return {} as Animation; } as never; });
afterEach(() => { vi.useRealTimers(); });

describe('story: held until it has arrived, never longer', () => {
  it('a part whose animation never finishes is released on its timer, and a later patch leaves it clickable', async () => {
    const box = document.createElement('div'), card = document.createElement('div'); card.setAttribute('data-kit', 'AskCard'); box.append(card); document.body.append(box);
    void stage([card]);
    expect(card.hasAttribute('inert')).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(card.hasAttribute('inert')).toBe(false);
    keepHeld(box);
    expect(card.hasAttribute('inert')).toBe(false);
  });
});
