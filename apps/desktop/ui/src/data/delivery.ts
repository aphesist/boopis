export type DeliveryPart = { text: string; room?: undefined } | { text: string; room: string };

const ROOM = /^room:([A-Za-z0-9][A-Za-z0-9._:-]*)(?:@([A-Za-z0-9_-]+))?$/i;

export function deliveryParts(
  deliver: string | null | undefined,
  rooms: ReadonlyArray<{ id: string; name: string }>,
  nameOf: (profile: string) => string = (p) => p
): DeliveryPart[] {
  const targets = (deliver ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  if (!targets.length) return [];
  const out: DeliveryPart[] = [];
  const add = (...p: DeliveryPart[]): void => { out.push(...p); };
  let before = '';
  targets.forEach((t, i) => {
    const sep = i === 0 ? '' : i === targets.length - 1 ? ' and ' : ', ';
    const word = t.toLowerCase();
    const m = ROOM.exec(t);
    const kind = m ? (rooms.some((r) => r.id === m[1]) ? 'room' : 'lost') : word === 'local' ? 'local' : word === 'origin' ? 'origin' : 'other';
    const same = kind === before;
    before = kind;
    const lead = (verb: string): string => sep + (same ? '' : verb);
    if (m) {
      const [, id = '', host] = m;
      const room = rooms.find((r) => r.id === id);
      if (room) add({ text: lead('posts to ') }, { text: room.name, room: room.id }, { text: host ? ` (hosted by ${nameOf(host)})` : '' });
      else add({ text: lead('posts to ') + t + ' (not one of your groups)' });
    } else if (word === 'local') add({ text: lead('saved on this computer, ') + 'sent nowhere' });
    else if (word === 'origin') add({ text: lead('replies ') + 'where it was made' });
    else add({ text: lead('delivers to ') + t });
  });
  return out;
}

export const deliveryWords = (
  deliver: string | null | undefined,
  rooms: ReadonlyArray<{ id: string; name: string }>,
  nameOf?: (profile: string) => string
): string => deliveryParts(deliver, rooms, nameOf).map((p) => p.text).join('');
