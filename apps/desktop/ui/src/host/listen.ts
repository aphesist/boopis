export function listenHost(ev: { listen(cb: () => void): Promise<() => void> }, cb: () => void): () => void {
  let off: (() => void) | null = null, gone = false;
  void ev.listen(() => { cb(); }).then((u) => { if (gone) u(); else off = u; });
  return () => { gone = true; off?.(); };
}

export function listenHostWith<T>(ev: { listen(cb: (e: { payload: T }) => void): Promise<() => void> }, cb: (payload: T) => void): () => void {
  let off: (() => void) | null = null, gone = false;
  void ev.listen((e) => { cb(e.payload); }).then((u) => { if (gone) u(); else off = u; });
  return () => { gone = true; off?.(); };
}
