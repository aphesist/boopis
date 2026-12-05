/* stale-goldens.mjs's core: which stories it notes, and which it leaves alone. `node --test tests/lab/stale-goldens.test.mjs` */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command, goldenDir, isSource, render, staleStories, storyFiles } from './stale-goldens.mjs';

const visual = (story, area, state) => ({ check: 'visual', story, area, state, msg: 'differs' });
const summary = { findings: [visual('boards/dock', 'dock', 'K01'), visual('boards/dock', 'dock', 'K03'), visual('kit/dock', 'dock', 'typical'), { check: 'geometry.center', story: 'shell/sidebar', area: 'shell', state: 'typical' }] };
const files = { 'boards/dock': 'src/lab/stories/boards/boards.stories.ts', 'kit/dock': 'src/components/v7/dock/dock.stories.ts' };

test('the golden folder is the story id with __ for /', () => assert.equal(goldenDir('boards/dock'), 'tests/lab-golden/boards__dock/'));

test('a source is the story file, its area\'s module code, or shared code (kit, tokens, core); never a test, another story or another area', () => {
  const dock = { area: 'dock', file: files['boards/dock'] };
  assert.ok(isSource('src/lab/stories/boards/boards.stories.ts', dock));
  assert.ok(isSource('src/modules/dock/view.ts', dock));
  assert.ok(isSource('src/components/v7/dock/shape.ts', dock));
  assert.ok(isSource('src/components/v7/section-head/section-head.css', dock));
  assert.ok(isSource('src/styles/tokens.css', dock));
  assert.ok(isSource('src/core/settings.ts', dock));
  assert.ok(!isSource('src/modules/dock/view.test.ts', dock));
  assert.ok(!isSource('src/lab/stories/shell/sidebar.stories.ts', dock));
  assert.ok(!isSource('src/modules/session/list.ts', dock));
  assert.ok(!isSource('docs/UI-LAB.md', dock));
});

test('the dock redesign without a retake is noted, once per story, with its states', () => {
  const out = staleStories({ changed: ['src/components/v7/dock/shape.ts', 'src/modules/session/list.ts'], summary, files });
  assert.deepEqual(out.map((s) => [s.story, s.states, s.sources]), [['boards/dock', ['K01', 'K03'], ['src/components/v7/dock/shape.ts']], ['kit/dock', ['typical'], ['src/components/v7/dock/shape.ts']]]);
});

test('a retaken golden, an unrelated change, or no visual difference is not noted', () => {
  assert.deepEqual(staleStories({ changed: ['src/components/v7/dock/shape.ts', 'tests/lab-golden/boards__dock/K01@catalog.png', 'tests/lab-golden/kit__dock/hashes.json'], summary, files }), []);
  assert.deepEqual(staleStories({ changed: ['src/modules/session/list.ts', 'docs/UI-LAB.md'], summary, files }), []);
  assert.deepEqual(staleStories({ changed: ['src/modules/dock/view.ts'], summary: { findings: [] }, files }), []);
});

test('against the base run, only a story whose differing states rose is noted', () => {
  const baseSummary = { findings: [visual('boards/dock', 'dock', 'K01'), visual('kit/dock', 'dock', 'typical')] };
  const out = staleStories({ changed: ['src/modules/dock/view.ts'], summary, files, baseSummary });
  assert.deepEqual(out.map((s) => [s.story, s.states.length, s.before]), [['boards/dock', 2, 1]]);
});

test('warnings: one per story against the base run, capped at 10; without it one that points to the step summary', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ story: 'shell/s' + i, area: 'shell', golden: goldenDir('shell/s' + i), states: ['a'], before: 0, sources: ['src/modules/shell/x.ts'] }));
  const vs = render(many, 'abcdef0123456789', { compared: true });
  assert.equal(vs.warnings.length, 10);
  assert.match(vs.warnings[9], /3 more stories: see the step summary/);
  assert.match(vs.warnings[0], /^::warning title=Golden not retaken\?::shell\/s0: 1 source file\(s\) changed since abcdef0123 .* \(0 in the base run\)/);
  const alone = render(many, 'abcdef0123456789', { compared: false });
  assert.equal(alone.warnings.length, 1);
  assert.match(alone.warnings[0], /12 stories .* see the step summary/);
  assert.equal(alone.summary.split('\n').filter((l) => l.startsWith('- ')).length, 12);
  assert.match(render([], 'abcdef0123456789').summary, /None since/);
});

test('workflow commands escape their data and properties', () => {
  assert.equal(command('warning', '50% done\r\nnext', { title: 'a: b, c' }), '::warning title=a%3A b%2C c::50%25 done%0D%0Anext');
  assert.equal(command('notice', 'plain'), '::notice::plain');
});

test('story ids map to the files that define them (fixture tree)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stale-goldens-'));
  try {
    mkdirSync(join(root, 'src/lab/stories/boards'), { recursive: true });
    mkdirSync(join(root, 'src/components/v7/dock'), { recursive: true });
    writeFileSync(join(root, 'src/lab/stories/boards/boards.stories.ts'), "const a = { id: 'boards/dock', area: 'dock' };\nconst b = { id: 'nina' };\nconst c = { id: `boards/bots` };\n");
    writeFileSync(join(root, 'src/components/v7/dock/dock.stories.ts'), "export default { id: 'kit/dock' };\n");
    writeFileSync(join(root, 'src/components/v7/dock/dock.ts'), "const x = { id: 'kit/other' };\n");
    assert.deepEqual(storyFiles(root), { 'boards/dock': 'src/lab/stories/boards/boards.stories.ts', 'boards/bots': 'src/lab/stories/boards/boards.stories.ts', 'kit/dock': 'src/components/v7/dock/dock.stories.ts' });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
