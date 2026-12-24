import RFB from '../../vendor/novnc/core/rfb.js';
import type { Channel, Viewer } from './screen';

export function novnc(holder: HTMLElement, channel: Channel): Viewer {
  const rfb = new RFB(holder, channel, { shared: true });
  rfb.viewOnly = true;
  rfb.scaleViewport = true;
  rfb.clipViewport = false;
  rfb.resizeSession = false;
  rfb.focusOnClick = false;
  rfb.background = 'transparent';
  const hands = (on: boolean): void => { rfb.viewOnly = !on; rfb.focusOnClick = on; if (on) rfb.focus(); };
  return { close: () => { try { rfb.disconnect(); } catch { } }, hands };
}
