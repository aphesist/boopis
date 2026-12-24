import { modelMark } from '@boopis/ui';
import type { AskAnswer, AskCardOpts, StepOpts, ToolRowOpts, TurnFootOpts } from '@boopis/ui';
import { cap1 } from '../../core/dom';
import type { AgentTurn, FormSpec, FormStatus, Step, Todo } from '../../data';
import { toolWords, workKind, workSummary } from '../../data/tool-words';
import { choiceNames, formShape } from '../../data/needs';
import { totals, whatChanges } from './what-changes';
import { UNGOVERNED_TIP, UNKNOWN_MODEL } from './attribution';
import { clock } from '../../host/map';

export function workLine(a: Pick<AgentTurn, 'steps' | 'stepCount' | 'status' | 'time'>): string {
  const what = workSummary(a.steps, a.stepCount);
  if (a.status === 'running') return what;
  const lead = a.status === 'stopped' ? 'Stopped after ' : 'Worked for ';
  return a.time ? lead + a.time.replace(/^0m\s+/, '') + ': ' + what.charAt(0).toLowerCase() + what.slice(1) : what;
}
const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
export function stepRow(s: Step, now = false, counts?: (path: string) => readonly [number, number] | null): StepOpts {
  const more = { ...(s.time ? { time: s.time } : {}) };
  if (s.kind === 'fail' && !s.mono) return { text: [s.title, ...(s.meta ?? [])].join('  '), state: 'failed', ...more };
  if (s.kind === 'escalate') return { text: [s.title, ...(s.meta ?? [])].join('  '), state: now ? 'now' : 'log', icon: 'ladder', ...more };
  const what = s.meta?.[0] ?? '', kind = s.mono ? workKind(s.title) : null;
  if (!s.mono) return { text: [s.title, ...(s.meta ?? [])].join('  '), state: now ? 'now' : 'done', ...more };
  const n = kind === 'changed' && what && s.kind !== 'refused' ? counts?.(what) ?? null : null;
  const text = kind === 'read' ? 'Read ' + (what ? baseName(what) : 'a file')
    : kind === 'searched' ? 'Searched' + (what ? ' for ' + what : '')
    : kind === 'changed' ? 'Changed ' + (what ? baseName(what) : 'a file') + (n ? ', +' + n[0] + ' −' + n[1] : '')
    : kind === 'ran' ? 'Ran ' + (what || 'a command')
    : cap1(toolWords(s.title)) + (what ? '  ' + what : '');
  const said = s.why ? text + '. ' + s.why : text;
  return { text: said, state: now && s.kind !== 'refused' ? 'now' : 'log', icon: kind === 'changed' ? 'pen' : kind === 'ran' ? 'terminal' : 'session', ...(s.kind === 'fail' ? { word: s.word ?? 'failed' } : s.kind === 'refused' ? { word: 'refused' } : {}), ...more };
}
const sameCall = (a: Step, b: Step): boolean => a.title === b.title && (a.meta?.[0] ?? '') === (b.meta?.[0] ?? '');
export function stepRows(a: Pick<AgentTurn, 'steps' | 'status'>, counts?: (path: string) => readonly [number, number] | null): StepOpts[] {
  const out: StepOpts[] = [];
  let run: { kind: 'read' | 'searched'; n: number; at: number } | null = null;
  a.steps.forEach((s, i) => {
    const now = a.status === 'running' && i === a.steps.length - 1;
    const kind = s.mono && !s.kind ? workKind(s.title) : null;
    const prev = a.steps[i - 1];
    if (s.kind === 'fail' && s.mono && !s.word && prev && !prev.kind && sameCall(prev, s) && !run && out.length) { out[out.length - 1] = stepRow(s, false, counts); return; }
    if ((kind === 'read' || kind === 'searched') && !now) {
      if (run && run.kind === kind) { run.n++; out[run.at] = { text: kind === 'read' ? 'Read ' + run.n + ' files' : 'Searched ' + run.n + ' patterns', state: 'log', icon: 'session' }; return; }
      run = { kind, n: 1, at: out.length };
    } else run = null;
    out.push(stepRow(s, now, counts));
  });
  return out;
}

export function tasksCard(todos: readonly Todo[], running = true): ToolRowOpts {
  const doing = todos.findIndex((t) => t[1] === 'doing'), done = todos.filter((t) => t[1] === 'done').length;
  const at = doing >= 0 ? doing + 1 : Math.min(todos.length, done + 1);
  return {
    variant: 'bot', tool: 'Tasks', target: running ? 'step ' + at + ' of ' + todos.length : done + ' of ' + todos.length + ' done', state: running ? 'running' : 'done',
    steps: todos.map(([text, st]) => ({ text: cap1(text), state: st === 'done' ? 'done' : st === 'doing' && running ? 'now' : 'todo' })), attrs: { 'data-tasks': '' }
  };
}

export type AskShape = 'tool' | 'approval' | 'card';
const choiceOf = (f: FormSpec): { names: readonly string[] } | null => { const names = choiceNames(f); return names ? { names } : null; };
export const askShape = (f: FormSpec): AskShape => formShape(f);
const GRANT: Readonly<Record<string, string>> = { session: 'Always allow this session', always: 'Always allow' };
export function toolAnswers(f: FormSpec): AskAnswer[] {
  const names = choiceOf(f)?.names ?? [];
  const out: AskAnswer[] = [{ label: 'Deny', value: 'deny', outline: true, keys: 'esc' }];
  for (const n of names) if (n !== 'once' && n !== 'deny') out.push({ label: GRANT[n] ?? cap1(n), value: n });
  if (names.includes('once')) out.push({ label: 'Hold to allow once', value: 'once', primary: true, hold: true });
  return out;
}
const count = (diff: string | undefined, sign: string): number => (diff ?? '').split('\n').filter((l) => l.startsWith(sign)).length;
export const RECEIPT: Readonly<Record<string, string>> = { once: 'Allowed once', session: 'Allowed for this session', always: 'Always allowed', deny: 'Denied' };
export const CUT_SHORT = 'There were too many lines to show them again.';
export interface AskState { status?: FormStatus | undefined; choice?: string | undefined; at?: string | undefined; note?: string | undefined; stopped?: boolean | undefined }
export function toolRow(f: FormSpec, model: string, st: AskState = {}): ToolRowOpts {
  const edit = !!f.file;
  const command = (f.why ?? '').split('\n').filter(Boolean).pop() ?? '';
  const status = st.status ?? f.resolved;
  const lapsed = status === 'expired', stopped = st.stopped ?? f.ended?.stopped, files = f.about?.files ?? [], at = st.at ?? (f.ended?.when ? clock(new Date(f.ended.when)) : undefined);
  const word = lapsed ? (stopped ? 'Stopped' : 'No answer') : status === 'cancelled' ? RECEIPT['deny'] : status === 'submitted' ? RECEIPT[st.choice ?? f.ended?.choice ?? 'once'] ?? 'Allowed' : '';
  const after = whatChanges(f.about, !status), n = f.about ? totals(f.about) : { add: count(f.diff, '+'), del: count(f.diff, '-') };
  return {
    kind: edit ? 'edit' : 'command', ...(files.length > 1 ? { tool: files.length + ' files', text: true, target: files.map((x) => x.path).join(', ') } : { tool: f.file ?? (f.code ? 'Python' : command || f.title) }), ...(model ? { model } : {}),
    ...(edit && (f.diff || f.about) && n.add !== undefined ? { add: n.add, del: n.del } : {}), ...(f.code ? { command: f.code, open: !status } : {}), ...(after ? { after } : {}),
    ...(status ? { state: 'done', word: [word, at].filter(Boolean).join(' '), ...(lapsed && !stopped ? { wordTone: 'owe' as const } : {}), ...(st.note ? { note: st.note } : {}) } : { state: 'waiting', ask: { variant: 'attached', ask: f.title, answers: toolAnswers(f) } }),
    ...(f.about?.cut ? { why: CUT_SHORT } : {}),
    attrs: { 'data-form-id': f.id, ...(files.length > 1 ? { 'data-many': '' } : {}) }
  };
}
export function approvalCard(f: FormSpec, model: string, st: AskState = {}): AskCardOpts {
  const status = st.status ?? f.resolved;
  const base = { ask: f.title, who: f.name ?? 'asked during the turn', ...(model ? { model } : {}), attrs: { 'data-form-id': f.id } };
  if (status === 'submitted' || status === 'cancelled') return { ...base, state: 'answered', receipt: [status === 'submitted' ? 'approved' : 'denied', st.at].filter(Boolean).join(' ') };
  if (status === 'expired') return { ...base, state: 'lapsed', ...(f.why ? { sub: f.why } : {}), answers: [] };
  return {
    ...base, variant: 'standalone', state: 'needs', ...(f.why ? { sub: f.why } : {}),
    answers: [{ label: f.submit?.label ?? 'Hold to approve', value: 'approve', primary: true, hold: f.submit?.hold !== false }, ...(f.cancel === false ? [] : [{ label: 'Deny', value: 'deny', keys: 'esc', outline: true }])]
  };
}
export const lapsedCard = (f: FormSpec, model: string): AskCardOpts => ({ state: 'lapsed', ...(model ? { model } : {}), who: 'asked during the turn', ask: f.title, ...(f.file ? { sub: f.file } : f.why ? { sub: f.why } : {}), answers: [], attrs: { 'data-form-id': f.id } });
export const isOpen = (f: FormSpec, st?: AskState): boolean => !(st?.status ?? f.resolved);

const names = (model: string): string => modelMark.parse(model).map((m) => modelMark.short(m) || modelMark.called(m) || m).join(' → ');
export interface FootCan { checkpoint: number; undo: { ok: boolean; why?: string } | null; edit: boolean; fork: boolean }
export function footOf(a: AgentTurn, can: FootCan): TurnFootOpts | null {
  if (a.status === 'running' || a.refused) return null;
  const last = modelMark.last(a.model);
  const note = [a.why, !a.steps.length && a.stepCount ? a.stepCount + (a.stepCount === 1 ? ' step' : ' steps') : ''].filter(Boolean).join(', ');
  return {
    kind: 'session', ...(last ? { model: last, modelName: names(a.model) } : { modelName: UNKNOWN_MODEL }), ...(note ? { note } : {}),
    ...(a.ungoverned ? { badge: 'ungoverned', badgeTip: UNGOVERNED_TIP } : {}), ...(a.time ? { time: a.time } : {}), ...(a.cost ? { cost: a.cost } : {}),
    ...(can.checkpoint ? { label: 'Checkpoint ' + can.checkpoint } : {}),
    actions: [
      ...(can.undo ? [{ label: 'Undo', value: 'undo', icon: 'back', ...(can.undo.ok ? { tip: 'Rewind the files to before this turn' } : { disabled: true, tip: can.undo.why }) }] : []),
      ...(can.edit ? [{ label: 'Edit from here', value: 'edit', icon: 'pen' }] : []), ...(can.fork ? [{ label: 'Fork', value: 'fork', icon: 'fork' }] : [])
    ]
  };
}
export const sayTurn = (a: AgentTurn): string => (modelMark.parse(a.model).map((m) => modelMark.called(m) || m).join(' then ') || 'unknown model') + (a.status === 'running' ? ', working' : ', ' + a.time + ', ' + a.cost) + (a.ungoverned ? ', ungoverned' : '');
export function statusOf(a: AgentTurn, waiting: boolean): { phrase: string; working: boolean } | null {
  if (a.status !== 'running') return null;
  if (waiting) return { phrase: 'Waiting for your approval', working: false };
  if (a.blank?.deadline && !a.blank.answer && a.blank.guess === undefined) return { phrase: 'Waiting for you', working: false };
  if (a.retrying) return { phrase: 'Retrying', working: false };
  const last = a.steps[a.steps.length - 1];
  const doing = last ? (last.mono ? toolWords(last.title) : last.title) : '';
  return { phrase: cap1(doing || 'Working'), working: true };
}
