/* How a bot's tool calls read in its thread: which tools run a shell, and a file a call wrote as its card. */
import type { FileMessage } from '../../data/types';
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** the tools whose row leads with the terminal's glyph, and those that write a file (a written file is its card) */
export const SHELL = new Set(['terminal', 'process', 'execute_code']);
export const FILE_TOOLS = new Set(['write_file', 'patch']);
const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
/** a written file as its card: its name and one line about it ("41 lines", "+12 −3"); null when the engine did not say which file */
export function fileOf(p: Record<string, unknown>, target: string): Pick<FileMessage, 'name' | 'meta'> | null {
  const args = (p['args'] && typeof p['args'] === 'object' ? p['args'] : {}) as Record<string, unknown>;
  const path = str(args['path']) || str(args['file_path']) || target;
  if (!path) return null;
  const content = str(args['content']), diff = str(p['inline_diff']);
  const lines = (sign: string): number => diff.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length;
  const meta = content ? content.split('\n').length + (content.split('\n').length === 1 ? ' line' : ' lines') : diff ? '+' + lines('+') + ' −' + lines('-') : '';
  return { name: baseName(path), meta };
}
/** why a call failed, in one line: the engine's own summary when it is short, else nothing more than that it failed */
export function failedWhy(p: Record<string, unknown>): string {
  const said = (str(p['summary']) || '').replace(/\s+/g, ' ').trim();
  return said && said.length <= 60 ? said : '';
}

