export function dockRoom(o: { centred: boolean; viewportW: number; centerX: number; viewLeft: number; viewRight: number; flare: number }): number {
  const cx = o.centred ? o.viewportW / 2 : o.centerX;
  return Math.floor(2 * (Math.min(cx - o.viewLeft, o.viewRight - cx) - o.flare - 2));
}
