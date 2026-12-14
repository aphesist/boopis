/* The viewer of a bot's screen: noVNC's core (vendor/novnc, unmodified), view only, over a channel the host feeds. This is the one
   file that imports it, so everything else reads and tests the screen without loading a viewer. */
import RFB from '../../vendor/novnc/core/rfb.js';
import type { Channel, Viewer } from './screen';

/** show the screen the host feeds on `channel` inside `holder`, scaled to it; nothing is ever sent but the viewer's own asks for a picture */
export function novnc(holder: HTMLElement, channel: Channel): Viewer {
  const rfb = new RFB(holder, channel, { shared: true });
  rfb.viewOnly = true;
  rfb.scaleViewport = true;
  rfb.clipViewport = false;
  rfb.resizeSession = false;
  rfb.focusOnClick = false;
  rfb.background = 'transparent';
  /* keys, pointer and clipboard are the person's only while they have the screen (the host drops them otherwise, too) */
  const hands = (on: boolean): void => { rfb.viewOnly = !on; rfb.focusOnClick = on; if (on) rfb.focus(); };
  return { close: () => { try { rfb.disconnect(); } catch { /* it was closed already */ } }, hands };
}
