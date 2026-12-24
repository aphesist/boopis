import { kit, orbHtml } from '@boopis/ui';
import { data } from '../../data';

type Row = { value: string; label: string; desc?: string; leadHTML?: string; icon?: string };

export interface TriggerHost {
  sessionId(): string | null;
  cwd(): string | null;
}

export function triggerKinds(): { files: boolean; slash: boolean } {
  const f = data().files;
  return { files: typeof f.complete === 'function', slash: typeof f.slash === 'function' };
}
export function triggerHint(started = false): string {
  const k = triggerKinds();
  const at = k.files && started ? '@ files' : data().bots.snapshot().bots.length ? '@ bots' : '';
  return [at, k.slash ? '$ skills' : '', k.slash ? '/ commands' : ''].filter(Boolean).join(', ');
}

const fileRows = async (q: string, h: TriggerHost): Promise<Row[]> => {
  const r = await data().files.complete('@file:' + q, h.sessionId(), h.cwd());
  return r.items.map((i) => ({ value: i.text.replace(/^@/, ''), label: i.display, ...(i.meta ? { desc: i.meta } : {}), icon: /[:/]$/.test(i.text) ? 'folder' : 'file' }));
};
const botRows = (q: string): Row[] => data().bots.snapshot().bots
  .filter((b) => !q || b.id.toLowerCase().startsWith(q) || b.name.toLowerCase().startsWith(q))
  .map((b) => ({ value: b.id, label: b.name, ...(b.role ? { desc: b.role } : {}), leadHTML: orbHtml(b, { size: 16, still: true }) }));
const slashRows = async (q: string, h: TriggerHost, kind: 'command' | 'skill'): Promise<Row[]> => {
  const slash = data().files.slash;
  if (!slash) return [];
  const r = await slash('/' + q, h.sessionId());
  return r.items.filter((i) => i.kind === kind).map((i) => ({ value: i.text.replace(/^\//, ''), label: kind === 'command' ? i.display : i.display.replace(/^\//, ''), ...(i.meta ? { desc: i.meta } : {}), ...(kind === 'skill' ? { icon: 'bolt' } : {}) }));
};

export function wireTriggers(c: HTMLElement, h: TriggerHost): void {
  const k = triggerKinds();
  if (k.files) {
    kit.mentions(c, {
      label: 'Mention', entries: () => [],
      query: async (q) => [...(h.sessionId() ? await fileRows(q, h).catch(() => []) : []), ...botRows(q)],
      write: (v) => '@' + v + (/[:/]$/.test(v) ? '' : ' ')
    });
  }
  if (k.slash) {
    kit.mentions(c, { trigger: '/', label: 'Commands', entries: () => [], query: (q) => slashRows(q, h, 'command'), write: (v) => '/' + v + ' ' });
    kit.mentions(c, { trigger: '$', label: 'Skills', entries: () => [], query: (q) => slashRows(q, h, 'skill'), write: (v) => '/' + v + ' ' });
  }
}
