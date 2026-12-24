/* What a bot is doing, in words, from the name of the tool the engine says it is in. Pure: the room's presence line (a member's
   `member_activity.tool`) and a bot's own chat (`tool.start`'s `name`) read a tool the same way.

   The engine names a tool by its registry name: its own tools by a word ("read_file", "terminal"), a connected (MCP) server's tool
   as `mcp__<server>__<tool>` (`tools/mcp_tool_schema.py` `mcp_prefixed_tool_name`, each part with every character outside
   [A-Za-z0-9_] made "_"). A server is often named after its one tool ("fetch" serving "fetch"), so the two are said once: the
   tool's words, after the server's when they add something ("github create issue"), alone when they start with it ("fetch",
   "github search"). */

export const NOTHING_WRITTEN = 'nothing written';

const TOOL_WORDS: Readonly<Record<string, string>> = {
  terminal: 'in the terminal', process: 'in the terminal', execute_code: 'running code', read_file: 'reading a file', search_files: 'searching files',
  write_file: 'writing a file', patch: 'editing a file', web_search: 'searching the web', web_extract: 'reading a page', todo: 'updating its list',
  memory: 'going through its memory', session_search: 'looking through past sessions', delegate_task: 'handing off a task', clarify: 'asking a question',
  vision_analyze: 'looking at an image', image_generate: 'making an image', skill_view: 'reading a skill', skills_list: 'looking at its skills',
  send_message: 'sending a message', text_to_speech: 'recording speech', cronjob: 'scheduling', ship: 'shipping its change'
};

/** the engine's prefix for a connected server's tool, and the boundary between the server and the tool */
const MCP = /^mcp__(.+?)__(.+)$/;
const words = (s: string): string[] => s.split(/[_\s-]+/).filter(Boolean);

/** a connected server's tool, its name said once: "fetch" for fetch's fetch, "github search" for github's github_search */
function serverTool(server: string, tool: string): string {
  const s = words(server), t = words(tool);
  if (!t.length) return s.join(' ');
  if (!s.length || t[0]?.toLowerCase() === s[0]?.toLowerCase()) return t.join(' ');
  return [...s, ...t].join(' ');
}

/** the tool a bot is in, as the words the presence line says ("reading a file", "using fetch"); '' for no tool */
export function toolWords(tool: string | null | undefined): string {
  const t = String(tool ?? '').trim();
  if (!t) return '';
  if (TOOL_WORDS[t]) return TOOL_WORDS[t];
  if (t.startsWith('browser_')) return 'in the browser';
  const m = MCP.exec(t);
  if (m) return 'using ' + serverTool(m[1] ?? '', m[2] ?? '');
  return 'using ' + words(t.replace(/^mcp_/, '')).join(' ');
}

/* ───────── a turn's work, in one line (the thread's work line: boards 10, S20, S23) ───────── */
const WORK: ReadonlyArray<readonly [verb: string, one: string, many: string, tools: readonly string[]]> = [
  ['read', 'file', 'files', ['read_file', 'skill_view', 'web_extract', 'vision_analyze']],
  ['searched', 'pattern', 'patterns', ['search_files', 'web_search', 'session_search']],
  ['changed', 'file', 'files', ['write_file', 'patch']],
  ['ran', 'command', 'commands', ['terminal', 'process', 'execute_code']]
];
/** which kind of work a tool call is (`read`, `searched`, `changed`, `ran`), null for a tool there is no word for */
export type WorkKind = 'read' | 'searched' | 'changed' | 'ran';
export const workKind = (tool: string): WorkKind | null => (WORK.find((w) => w[3].includes(tool))?.[0] as WorkKind | undefined) ?? null;
/** what a turn's steps did, counted by kind in the order they first happened: "Read 6 files, ran 2 commands". Tools it has no word for
    are counted together ("3 other steps"); steps that are not tool calls at all (a provider that says its steps in words) are "8 steps".
    `count` is how many steps the turn had when its list is not at hand. Pure. */
export function workSummary(steps: ReadonlyArray<{ title: string; mono?: boolean | undefined; kind?: string | undefined; word?: string | undefined }>, count = steps.length): string {
  const order: number[] = [], n = new Map<number, number>();
  let other = 0, refused = 0, unwritten = 0;
  for (const s of steps) {
    if (s.word === NOTHING_WRITTEN) { unwritten++; continue; }
    if (s.mono && s.kind === 'fail' && !s.word) continue;   /* a tool call that failed is the call already counted, not another step */
    if (s.kind === 'refused') { refused++; continue; }   /* a call that never ran did no work: it is said apart (QA B1) */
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

/* ───────── a call that never ran (the plugin's `tool.refused`, QA B1) ───────── */
/** why a call was refused, in one short line, by the policy's tag (plugins/boopis/policy) or the engine's block type. The model is told
    the long reason; the row says this. An unknown tag says the engine's own first sentence when it is short, else only that it was refused. */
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

/** a tool call's name on its row in a bot's chat, as board 11 writes it ("Read", "Terminal"): the engine's own tools by a word, any other
    by what it is doing ("Using fetch") */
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
