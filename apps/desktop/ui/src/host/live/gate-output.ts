export const GATE_RESTORED = 'Nothing was kept, and every file is as it was.';
export function gateOutput(result: unknown): string[] {
  if (typeof result !== 'string' || !result.trim()) return [];
  let text = result;
  try { const j = JSON.parse(result) as { output?: unknown; reason?: unknown }; text = typeof j.output === 'string' && j.output.trim() ? j.output : typeof j.reason === 'string' ? j.reason : result; } catch { text = result; }
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  return lines.length > 12 ? [...lines.slice(0, 12), '… ' + (lines.length - 12) + ' more lines'] : lines;
}
