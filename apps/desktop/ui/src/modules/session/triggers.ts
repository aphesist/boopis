/* What a session's composer opens as you type (QA B4; boards S31, S32): "@" names a file or a bot, "/" a command, "$" a skill. Each
   is the kit's list over the composer (composerMentions with its trigger), idle or while a turn runs, in a new session's composer and in
   a started one. The model that answers is chosen on the composer's line, never from "@" (the lead, QA B4). A list whose source this
   provider does not have is never wired, and the placeholder does not promise it (`triggerHint`). */
import { kit, orbHtml } from '@boopis/ui';
import { data } from '../../data';

/** the menu rows a list shows */
type Row = { value: string; label: string; desc?: string; leadHTML?: string; icon?: string };

export interface TriggerHost {
  /** the session the composer belongs to; null for a new session's composer */
  sessionId(): string | null;
  /** the folder a new session will work in (where "@" looks before the session exists) */
  cwd(): string | null;
}

/** which lists this provider can fill: files and bots for "@", commands for "/", skills for "$" */
export function triggerKinds(): { files: boolean; slash: boolean } {
  const f = data().files;
  return { files: typeof f.complete === 'function', slash: typeof f.slash === 'function' };
}
/** what the placeholder promises after its question: only the lists that exist (REPASS rule 2). The engine lists files only for a
    session it has (a new session's composer has none yet), so there "@" names bots, and is promised only when there are some */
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

/** wire the three lists on a composer just drawn (`c` is the kit Composer's root) */
export function wireTriggers(c: HTMLElement, h: TriggerHost): void {
  const k = triggerKinds();
  if (k.files) {
    kit.mentions(c, {
      label: 'Mention', entries: () => [],
      query: async (q) => [...(h.sessionId() ? await fileRows(q, h).catch(() => []) : []), ...botRows(q)],
      /* a folder keeps the list open on what is inside it */
      write: (v) => '@' + v + (/[:/]$/.test(v) ? '' : ' ')
    });
  }
  if (k.slash) {
    kit.mentions(c, { trigger: '/', label: 'Commands', entries: () => [], query: (q) => slashRows(q, h, 'command'), write: (v) => '/' + v + ' ' });
    /* the engine runs a skill named as "/name" anywhere in a message: "$" finds it, and the pick is written that way */
    kit.mentions(c, { trigger: '$', label: 'Skills', entries: () => [], query: (q) => slashRows(q, h, 'skill'), write: (v) => '/' + v + ' ' });
  }
}
