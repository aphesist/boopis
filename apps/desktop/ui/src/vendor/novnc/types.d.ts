/* What boopis uses of noVNC's core, typed (the core itself is plain JavaScript and is not edited here). */
declare module '*/novnc/core/rfb.js' {
  export default class RFB {
    constructor(target: HTMLElement, channel: object, options?: { shared?: boolean });
    viewOnly: boolean;
    scaleViewport: boolean;
    clipViewport: boolean;
    resizeSession: boolean;
    focusOnClick: boolean;
    background: string;
    addEventListener(type: string, fn: (e: Event) => void): void;
    focus(options?: { preventScroll?: boolean }): void;
    disconnect(): void;
  }
}
