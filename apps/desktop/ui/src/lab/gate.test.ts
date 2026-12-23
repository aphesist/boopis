import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const GATE = resolve(__dirname, '../../tests/lab/gate.mjs');
let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lab-gate-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const gate = (check: string, blocking: string): number | null => {
  const file = join(dir, 'summary.json');
  writeFileSync(file, JSON.stringify({ findings: [{ story: 'kit/a', state: 'typical', check, msg: 'x', el: '' }] }));
  return spawnSync(process.execPath, [GATE, file], { env: { ...process.env, LAB_V7_BLOCKING: 'kit', LAB_VISUAL_BLOCKING: blocking } }).status;
};

it('fails on a screenshot difference only when LAB_VISUAL_BLOCKING is 1, and on any other check either way', () => {
  expect([gate('visual', ''), gate('visual', '0'), gate('visual', '1')]).toEqual([0, 0, 1]);
  expect([gate('axe', ''), gate('axe', '1')]).toEqual([1, 1]);
});
