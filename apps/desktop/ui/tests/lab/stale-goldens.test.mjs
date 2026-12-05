/* stale-goldens.mjs's core: which stories it notes, and which it leaves alone. `node --test tests/lab/stale-goldens.test.mjs` */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goldenDir, isSource, render, staleStories, storyFiles } from './stale-goldens.mjs';

const visual = (story, area, state) => ({ check: 'visual', story, area, state, msg: 'differs' });
const summary = { findings: [visual('boards/dock', 'dock', 'K01'), visual('boards/dock', 'dock', 'K03'), visual('kit/dock', 'dock', 'typical'), { check: 'geometry.center', story: 'shell/sidebar', area: 'shell', state: 'typical' }] };
const files = { 'boards/dock': 'src/lab/stories/boards/boards.stories.ts', 'kit/dock': 'src/components/v7/dock/dock.stories.ts' };

test('the golden folder is the story id with __ for /', () => assert.equal(goldenDir('boards/dock'), 'tests/lab-golden/boards__dock/'));

test('a source is the story file, its area\'s files, or the kit folder of its area or kit id; never a test or another story', () => {
  const dock = { story: 'boards/dock', area: 'dock', file: files['boards/dock'] };
  assert.ok(isSource('src/lab/stories/boards/boards.stories.ts', dock));
  assert.ok(isSource('src/modules/dock/view.ts', dock));
  assert.ok(isSource('src/components/v7/dock/shape.ts', dock));
  assert.ok(!isSource('src/modules/dock/view.test.ts', dock));
  assert.ok(!isSource('src/lab/stories/shell/sidebar.stories.ts', dock));
  assert.ok(!isSource('src/modules/session/list.ts', dock));
  assert.ok(!isSource('docs/UI-LAB.md', dock));
  assert.ok(isSource('src/components/v7/button/button.ts', { story: 'kit/button', area: 'components', file: undefined }));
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

test('the output: a ::warning:: line per story and a summary line each', () => {
  const stale = staleStories({ changed: ['src/modules/dock/view.ts'], summary, files });
  const { warnings, summary: md } = render(stale, 'abcdef0123456789');
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /^::warning title=[^:]+::boards\/dock: 1 source file\(s\) changed since abcdef0123 \(src\/modules\/dock\/view\.ts\) but not tests\/lab-golden\/boards__dock\/, and 2 state\(s\) differ/);
  assert.match(md, /- `boards\/dock` \(dock\)/);
  assert.match(render([], 'abcdef0123456789').summary, /None/);
});

test('every story the lab draws with a literal id maps to its file', () => {
  const f = storyFiles();
  assert.equal(f['boards/dock'], 'src/lab/stories/boards/boards.stories.ts');
  assert.equal(f['kit/dock'], 'src/components/v7/dock/dock.stories.ts');
});
