import type { FileMessage } from '../../data/types';
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const SHELL = new Set(['terminal', 'process', 'execute_code']);
export const FILE_TOOLS = new Set(['write_file', 'patch']);
const baseName = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
export function fileOf(p: Record<string, unknown>, target: string): Pick<FileMessage, 'name' | 'meta'> | null {
  const args = (p['args'] && typeof p['args'] === 'object' ? p['args'] : {}) as Record<string, unknown>;
  const path = str(args['path']) || str(args['file_path']) || target;
  if (!path) return null;
  const content = str(args['content']), diff = str(p['inline_diff']);
  const lines = (sign: string): number => diff.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length;
  const meta = content ? content.split('\n').length + (content.split('\n').length === 1 ? ' line' : ' lines') : diff ? '+' + lines('+') + ' −' + lines('-') : '';
  return { name: baseName(path), meta };
}
export function failedWhy(p: Record<string, unknown>): string {
  const said = (str(p['summary']) || '').replace(/\s+/g, ' ').trim();
  return said && said.length <= 60 ? said : '';
}

