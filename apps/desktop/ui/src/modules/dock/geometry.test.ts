import { describe, expect, it } from 'vitest';
import { dockRoom } from './geometry';

describe('the room around the dock\'s middle', () => {
  const FLARE = 30;
  const open = { viewportW: 1200, viewLeft: 288, viewRight: 1200, centerX: (288 + 1200) / 2, flare: FLARE };
  const rail = { viewportW: 1200, viewLeft: 56, viewRight: 1200, centerX: (56 + 1200) / 2, flare: FLARE };
  it('on the column: the room around its centre line, which moves with the sidebar', () => {
    expect(dockRoom({ ...open, centred: false })).toBe(2 * (456 - FLARE - 2));
    expect(dockRoom({ ...rail, centred: false })).toBe(2 * (572 - FLARE - 2));
  });
  it('centred in the window: the room between the bars around the window\'s middle, never past the open sidebar', () => {
    const room = dockRoom({ ...open, centred: true });
    expect(room).toBe(2 * (600 - 288 - FLARE - 2));
    expect(600 - room / 2 - FLARE).toBeGreaterThanOrEqual(288);
    expect(dockRoom({ ...rail, centred: true })).toBe(2 * (600 - 56 - FLARE - 2));
  });
  it('centred in the window with the details panel open: the nearer bar sets the room', () => {
    expect(dockRoom({ viewportW: 1440, viewLeft: 288, viewRight: 1440 - 340, centerX: (288 + 1100) / 2, flare: FLARE, centred: true })).toBe(2 * (1100 - 720 - FLARE - 2));
  });
});
