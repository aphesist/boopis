export const NOTHING_WRITTEN = 'nothing written';

const TOOL_WORDS: Readonly<Record<string, string>> = {
  terminal: 'in the terminal', process: 'in the terminal', execute_code: 'running code', read_file: 'reading a file', search_files: 'searching files',
  write_file: 'writing a file', patch: 'editing a file', web_search: 'searching the web', web_extract: 'reading a page', todo: 'updating its list',
  memory: 'going through its memory', session_search: 'looking through past sessions', delegate_task: 'handing off a task', clarify: 'asking a question',
  vision_analyze: 'looking at an image', image_generate: 'making an image', skill_view: 'reading a skill', skills_list: 'looking at its skills',
  send_message: 'sending a message', text_to_speech: 'recording speech', cronjob: 'scheduling', ship: 'shipping its change'
};

const MCP = /^mcp__(.+?)__(.+)$/;
const words = (s: string): string[] => s.split(/[_\s-]+/).filter(Boolean);

function serverTool(server: string, tool: string): string {
  const s = words(server), t = words(tool);
  if (!t.length) return s.join(' ');
  if (!s.length || t[0]?.toLowerCase() === s[0]?.toLowerCase()) return t.join(' ');
  return [...s, ...t].join(' ');
}

export function toolWords(tool: string | null | undefined): string {
  const t = String(tool ?? '').trim();
  if (!t) return '';
  if (TOOL_WORDS[t]) return TOOL_WORDS[t];
  if (t.startsWith('browser_')) return 'in the browser';
  const m = MCP.exec(t);
  if (m) return 'using ' + serverTool(m[1] ?? '', m[2] ?? '');
  return 'using ' + words(t.replace(/^mcp_/, '')).join(' ');
}

const WORK: ReadonlyArray<readonly [verb: string, one: string, many: string, tools: readonly string[]]> = [
  ['read', 'file', 'files', ['read_file', 'skill_view', 'web_extract', 'vision_analyze']],
  ['searched', 'pattern', 'patterns', ['search_files', 'web_search', 'session_search']],
  ['changed', 'file', 'files', ['write_file', 'patch']],
  ['ran', 'command', 'commands', ['terminal', 'process', 'execute_code']]
];
export type WorkKind = 'read' | 'searched' | 'changed' | 'ran';
export const workKind = (tool: string): WorkKind | null => (WORK.find((w) => w[3].includes(tool))?.[0] as WorkKind | undefined) ?? null;
export function workSummary(steps: ReadonlyArray<{ title: string; mono?: boolean | undefined; kind?: string | undefined; word?: string | undefined }>, count = steps.length): string {
  const order: number[] = [], n = new Map<number, number>();
  let other = 0, refused = 0, unwritten = 0;
  for (const s of steps) {
    if (s.word === NOTHING_WRITTEN) { unwritten++; continue; }
    if (s.mono && s.kind === 'fail' && !s.word) continue;
    if (s.kind === 'refused') { refused++; continue; }
    const i = s.mono ? WORK.findIndex((w) => w[3].includes(s.title)) : -1;
    if (i < 0) { other++; continue; }
    if (!n.has(i)) order.push(i);
    n.set(i, (n.get(i) ?? 0) + 1);
  }
  const no = [...(refused ? [refused + (refused === 1 ? ' call refused' : ' calls refused')] : []), ...(unwritten ? [unwritten + (unwritten === 1 ? ' change' : ' changes') + ' not written'] : [])];
  if (!order.length && !other && no.length) { const line = no.join(''); return line.charAt(0).toUpperCase() + line.slice(1); }
  if (!order.length) { const c = Math.max(count, steps.length) - refused - unwritten; return [c + (c === 1 ? ' step' : ' steps'), ...no].join(', '); }
  const parts = order.map((i) => { const w = WORK[i] as typeof WORK[number], k = n.get(i) ?? 0; return w[0] + ' ' + k + ' ' + (k === 1 ? w[1] : w[2]); });
  if (other) parts.push(other + (other === 1 ? ' other step' : ' other steps'));
  parts.push(...no);
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

const REFUSED: Readonly<Record<string, string>> = {
  governed: 'Only ship changes files here.', governed_role: 'Only ship changes files here.', ship_only: 'Only ship changes files here.',
  session_surface: 'Only ship changes files here.', protected_path: 'That path is protected.', deny_rule: 'A rule blocks it.',
  default_deny: 'No rule allows it.', month_budget: 'The month’s budget is spent.', run_cap: 'The run’s cap is reached.',
  attempt_over: 'This attempt is over.', ungoverned: 'Only in governed mode.', config_invalid: 'The settings could not be read.',
  ask_declined: 'You denied it.', ask_unanswered: 'Nobody answered in time.', ask_withdrawn: 'It was stopped before you answered.', ask_failed: 'boopis could not ask you.', stopped: 'It was stopped.', ask_limit: 'It asked too many times.', ask_busy: 'Its last question was still open.', ask_too_long: 'It was too long to show you.', ask_unshowable: 'boopis could not show it safely.', ship_in_progress: 'Its change is still being checked.',
  gate_missing: 'This project has no gate command.',
  careful_unset: 'The permission level is not set.', fail_closed: 'boopis could not check it.', network: 'No network inside exec.',
  kernel_denied: 'Not callable inside exec.', approvals_problem: 'Approvals are not safe on this bot.', bot_tier: 'This bot may not do that.', owner_answer: 'Only you can do that.',
  cap_reached: 'The run’s cap is reached.', unpriced: 'The model has no price.', review_held: 'The reviewer held it.', rule: 'A rule blocks it.',
  guardrail_block: 'A guardrail stopped it.', hosted_tool_refused: 'Not allowed here.', tool_scope_block: 'Not allowed here.'
};
export function refusalWords(reason: string | null | undefined, message?: string | null): string {
  const known = REFUSED[String(reason ?? '')];
  if (known) return known;
  const first = String(message ?? '').replace(/\s+/g, ' ').trim().split(/(?<=\.)\s/)[0] ?? '';
  return first && first.length <= 60 && !first.includes(': ') ? first : 'Refused.';
}

const TITLES: Readonly<Record<string, string>> = {
  terminal: 'Terminal', process: 'Terminal', execute_code: 'Code', read_file: 'Read', search_files: 'Search', write_file: 'Write', patch: 'Edit',
  web_search: 'Search the web', web_extract: 'Read page', todo: 'Tasks', memory: 'Memory', session_search: 'Past sessions', delegate_task: 'Hand off',
  clarify: 'Question', vision_analyze: 'Look', image_generate: 'Image', skill_view: 'Skill', skills_list: 'Skills', send_message: 'Message',
  text_to_speech: 'Speech', cronjob: 'Schedule', ship: 'Ship'
};
export function toolTitle(tool: string | null | undefined): string {
  const t = String(tool ?? '').trim();
  if (TITLES[t]) return TITLES[t];
  if (t.startsWith('browser_')) return 'Browser';
  const w = toolWords(t);
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Tool';
}
