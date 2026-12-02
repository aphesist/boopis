import { describe, expect, it } from 'vitest';
import { EVERYONE_HANDLES, HUMAN_HANDLE, MENTION_SOURCE, addressesYou, blockHTML, inlineHTML, markdownHTML, mentionHandles, mentionsOutside, pathCandidate, pathCandidates, resolveMentions, splitBlocks, upgradePaths } from './markdown';
import type { MarkdownCtx, MdBot } from './markdown';
import { codeOf, markdown, streamMarkdown } from './md-view';
import rule from '../../../../shared/data/room-mentions.json';

const BOTS: Record<string, MdBot> = { kai: { id: 'kai', name: 'kai', role: 'showrunner', color: '#4fc9a8', shape: 'circle' }, nina: { id: 'nina', name: 'nina', color: '#f23b5a', shape: 'triangle' } };
const ctx: MarkdownCtx = { mention: (h) => BOTS[h.toLowerCase()] ?? null, everyone: Object.values(BOTS) };
const dom = (h: string): HTMLElement => { const d = document.createElement('div'); d.innerHTML = h; return d; };

describe('markdown blocks', () => {
  it('splits paragraphs on blank lines and keeps one newline as a line break', () => {
    const d = dom(markdownHTML('one\ntwo\n\nthree'));
    const ps = d.querySelectorAll('p');
    expect(ps).toHaveLength(2);
    expect(ps[0]?.innerHTML).toBe('one<br>two');
  });
  it('never draws raw HTML', () => {
    const d = dom(markdownHTML('<img src=x onerror=alert(1)> <b>hi</b>'));
    expect(d.querySelector('img, b')).toBeNull();
    expect(d.textContent).toContain('<b>hi</b>');
  });
  it('draws three heading steps, never one size (QA B13)', () => {
    const d = dom(markdownHTML('# One\n\n## Two\n\n### Three\n\n#### Four'));
    expect([...d.querySelectorAll('.ui-md__h')].map((h) => h.getAttribute('data-h'))).toEqual(['1', '2', '3', '3']);
  });
  it('a code block scrolls on the kit\'s scroller, not a bar of its own (QA B12)', () => {
    const d = dom(markdownHTML('```js\nconst a = 1;\n```'));
    expect(d.querySelector('.ui-codeblock__pre')?.className).toContain('ui-scroll--x');
  });
  it('draws headings, rules, quotes, lists and tables', () => {
    const d = dom(markdownHTML('# Title\n\n---\n\n> **Before:** a\n> **After:** b\n\n- one\n- two\n  - nested\n3. three\n\n| a | b |\n|---|--:|\n| 1 | 2 |'));
    expect(d.querySelector('.ui-md__h')?.textContent).toBe('Title');
    expect(d.querySelector('.ui-md__h')?.getAttribute('role')).toBe('heading');
    expect(d.querySelector('hr.ui-md__hr')).not.toBeNull();
    expect(d.querySelector('blockquote strong')?.textContent).toBe('Before:');
    expect(d.querySelector('blockquote p')?.innerHTML).toContain('<br>');
    expect(d.querySelectorAll('.ui-md__lists > ul > li')).toHaveLength(2);
    expect(d.querySelector('.ui-md__lists > ol')?.textContent).toBe('three');
    expect(d.querySelector('ul li ul li')?.textContent).toBe('nested');
    expect(d.querySelector('td[data-align="right"]')?.textContent).toBe('2');
    expect(d.querySelector('.ui-md__table')?.getAttribute('role')).toBe('region');
  });
  it('starts an ordered list at its first number', () => {
    expect(markdownHTML('3. c\n4. d')).toContain('<ol start="3">');
  });
  it('reads a fence, its language and its lines; an unclosed fence is still code (a reply arriving)', () => {
    const b = splitBlocks('text\n\n```json\n{ "n": 5 }\n```\n\nafter');
    expect(b.map((x) => x.kind)).toEqual(['p', 'code', 'p']);
    const open = splitBlocks('```py\nprint(1)');
    expect(open[0]).toMatchObject({ kind: 'code', open: true });
    const d = dom(blockHTML(open[0]!));
    expect(d.querySelector('.ui-codeblock__lang')?.textContent).toBe('py');
    expect(d.querySelector('.ui-codeblock__n')?.textContent).toBe('1 line');
  });
  it('folds code past 14 lines to 12, with the rest one press away', () => {
    const src = '```\n' + Array.from({ length: 20 }, (_, i) => 'line ' + i).join('\n') + '\n```';
    const d = dom(markdownHTML(src));
    const well = d.querySelector('.ui-codeblock') as HTMLElement;
    expect(well.hasAttribute('data-folded')).toBe(true);
    expect(well.querySelectorAll('.ui-codeblock__l:not(.ui-codeblock__rest *)')).toHaveLength(12);
    expect(well.querySelector('[data-code="fold"]')?.textContent).toBe('Show 8 more lines');
    expect(codeOf(well).split('\n')).toHaveLength(20);
  });
  it('tints a diff', () => {
    const d = dom(markdownHTML('```diff\n@@ -1 +1 @@\n-old\n+new\n```'));
    expect([...d.querySelectorAll('.ui-codeblock__l')].map((l) => l.getAttribute('data-d'))).toEqual(['hunk', 'del', 'add']);
  });
});

describe('markdown inline', () => {
  it('styles bold, italics and struck text', () => {
    expect(inlineHTML('**a** *b* _c_ ~~d~~')).toBe('<strong>a</strong> <em>b</em> <em>c</em> <del>d</del>');
    expect(inlineHTML('snake_case_name and 2*3*4')).toBe('snake_case_name and 2*3*4');
  });
  it('keeps code as code, and styles nothing inside it', () => {
    expect(inlineHTML('`**x**`')).toBe('<code class="k7-chip-in k7-code">**x**</code>');
  });
  it('draws web links, and only web links', () => {
    const h = inlineHTML('[docs](https://example.org/a) and [x](javascript:alert(1))');
    const d = dom(h);
    const a = d.querySelectorAll('a');
    expect(a).toHaveLength(1);
    expect(a[0]?.getAttribute('href')).toBe('https://example.org/a');
    expect(a[0]?.getAttribute('data-tip')).toBe('example.org');
    expect(d.textContent).toContain('x');
  });
  it('links a bare address and leaves the sentence\'s full stop outside', () => {
    const d = dom(inlineHTML('See https://example.org/path. Then (https://a.b/c_(d)).'));
    const a = [...d.querySelectorAll('a')].map((x) => x.getAttribute('href'));
    expect(a).toEqual(['https://example.org/path', 'https://a.b/c_(d)']);
  });
  it('makes an image an attachment chip, never a remote load', () => {
    const d = dom(inlineHTML('![contact sheet](https://example.org/sheet.png)'));
    expect(d.querySelector('img')).toBeNull();
    expect(d.querySelector('[data-md-image]')?.textContent).toBe('contact sheet');
  });
});

describe('mentions', () => {
  it('match the engine\'s pattern: a trailing full stop is part of the handle', () => {
    expect(mentionHandles('@kai, then @Nina. and @moss')).toEqual(['kai', 'nina.', 'moss']);
  });
  it('resolve as the engine does: "@kai." names nobody called kai', () => {
    const members = [{ handle: 'kai' }, { handle: 'nina' }];
    expect(resolveMentions('@kai.', members).members).toEqual([]);
    expect(resolveMentions('ask @KAI now', members).members).toEqual([{ handle: 'kai' }]);
    expect(resolveMentions('@all', members)).toEqual({ members, everyone: true });
    expect(resolveMentions('@nobody', members).members).toEqual([]);
  });
  it('draw a known handle as a chip and leave an unknown one, or "@kai.", as text', () => {
    const d = dom(inlineHTML('@kai look, @nobody here, and @kai. done', ctx));
    const chips = d.querySelectorAll('[data-kit~="InlineChip"][data-kind="mention"]');
    expect(chips).toHaveLength(1);
    expect(chips[0]?.getAttribute('data-mention')).toBe('kai');
    expect(chips[0]?.getAttribute('aria-label')).toBe('kai, showrunner. Open its chat');
    expect(d.textContent).toContain('@nobody');
    expect(d.textContent).toContain('@kai. done');
  });
  it('draw @all with the members', () => {
    const d = dom(inlineHTML('@all ready?', ctx));
    expect(d.querySelector('[data-mention="@all"]')?.getAttribute('aria-label')).toBe('@all: kai, nina');
  });
  it('are not chips inside code or link labels', () => {
    const d = dom(inlineHTML('`@kai` and [@kai](https://x.y)', ctx));
    expect(d.querySelector('[data-kind="mention"]')).toBeNull();
  });
});

describe('paths', () => {
  it('read a code span as a path only when it looks like one', () => {
    expect(pathCandidate('episodes/2026/episode.json')).toBe('episodes/2026/episode.json');
    expect(pathCandidate('factcheck.md')).toBe('factcheck.md');
    expect(pathCandidate('src/main.rs:42:7')).toBe('src/main.rs');
    expect(pathCandidate('~/notes')).toBe('~/notes');
    expect(pathCandidate('uv run shorts.py --dry')).toBeNull();
    expect(pathCandidate('https://a.b/c.json')).toBeNull();
    expect(pathCandidate('1/2')).toBeNull();
    expect(pathCandidate('foo')).toBeNull();
  });
  it('stay code until the host resolves them, then become buttons', () => {
    const d = dom(markdownHTML('Saved in `out/a/beat.png` and `nowhere/x.md`.'));
    expect(pathCandidates(d)).toEqual(['out/a/beat.png', 'nowhere/x.md']);
    expect(d.querySelector('[data-abs]')).toBeNull();
    const n = upgradePaths(d, new Map([['out/a/beat.png', { path: 'out/a/beat.png', abs: '/w/out/a/beat.png', kind: 'file' as const }]]));
    expect(n).toBe(1);
    const b = d.querySelector('button[data-kind="file"][data-abs]') as HTMLElement;
    expect([b.dataset['abs'], b.getAttribute('data-kit')]).toEqual(['/w/out/a/beat.png', 'InlineChip']);
    expect(b.textContent).toBe('out/a/beat.png');
    expect(b.getAttribute('aria-label')).toContain('/w/out/a/beat.png');
    expect(d.querySelector('code[data-path="nowhere/x.md"]')).not.toBeNull();
  });
});

describe('the element side', () => {
  it('copies, wraps and unfolds a well', () => {
    const el = markdown('```\na\n```');
    const wrap = el.querySelector<HTMLButtonElement>('[data-code="wrap"]')!;
    wrap.click();
    expect(wrap.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.ui-codeblock')?.hasAttribute('data-wrap')).toBe(true);
  });
  it('streams block by block: finished blocks stay the same nodes', () => {
    const el = markdown('first paragraph');
    const first = el.firstElementChild;
    streamMarkdown(el, 'first paragraph\n\nsecond', {}, { animate: false });
    expect(el.firstElementChild).toBe(first);
    expect(el.children).toHaveLength(2);
    const drawn = streamMarkdown(el, 'first paragraph\n\nsecond, longer', {}, { animate: false });
    expect(el.firstElementChild).toBe(first);
    expect(drawn).toHaveLength(1);
    expect(el.lastElementChild?.textContent).toBe('second, longer');
  });
});

describe('a mention of a bot that is not in the room', () => {
  const members = [{ handle: 'kai' }, { handle: 'nina' }];
  const known = [{ handle: 'kai', name: 'kai' }, { handle: 'nina', name: 'nina' }, { handle: 'nimbus', name: 'nimbus' }];
  it('finds the bots a text names that exist and are not members, by the engine handle rule', () => {
    expect(mentionsOutside('@nimbus can you look?', members, known).map((b) => b.name)).toEqual(['nimbus']);
    expect(mentionsOutside('@NIMBUS and @nimbus and @kai', members, known).map((b) => b.name)).toEqual(['nimbus']);
    /* a trailing full stop is part of the handle, as the engine reads it: "@nimbus." names nobody */
    expect(mentionsOutside('thanks @nimbus.', members, known)).toEqual([]);
    expect(mentionsOutside('ask @nimbus, then @all', members, known).map((b) => b.name)).toEqual(['nimbus']);
    expect(mentionsOutside('@nobody and @kai', members, known)).toEqual([]);
  });
  it('draws a muted chip that says so, and leaves a handle no bot has as text', () => {
    const nimbus = { id: 'nimbus', name: 'nimbus', handle: 'nimbus' };
    const ctx = { mention: () => null, outside: (h: string) => (h === 'nimbus' ? nimbus : null) };
    const html = inlineHTML('@nimbus and @nobody', ctx);
    expect(html).toContain('data-out');
    expect(html).toContain("nimbus isn&#39;t in this room");
    expect(html).toContain('@nobody');
    expect(html).not.toContain('data-mention');
  });
});

describe('a mention of the person in a room (the engine’s handle for them, @user)', () => {
  const room: MarkdownCtx = { ...ctx, you: true };
  it('draws @user as the person’s own capsule (the kit\'s InlineChip you), "you" and no orb, never a bot’s', () => {
    const d = dom(inlineHTML('@user, the fixes are ready. Should she go ahead?', room));
    const you = d.querySelector('[data-kit~="InlineChip"][data-kind="you"]');
    expect(you?.textContent).toBe('you');
    expect(you?.querySelector('.ui-orb')).toBeNull();
    expect(you?.tagName).toBe('SPAN');   /* nothing to open */
    expect(d.textContent).toBe('you, the fixes are ready. Should she go ahead?');
  });
  it('reads it exactly as the engine reads a handle: any case, never with a mark glued to it, never outside a room', () => {
    expect(dom(inlineHTML('@User look', room)).querySelector('[data-kind="you"]')).not.toBeNull();
    expect(dom(inlineHTML('@user. look', room)).querySelector('[data-kind="you"]')).toBeNull();
    expect(dom(inlineHTML('@users look', room)).querySelector('[data-kind="you"]')).toBeNull();
    expect(dom(inlineHTML('@you look', room)).querySelector('[data-kind="you"]')).toBeNull();
    expect(dom(inlineHTML('@user look', ctx)).querySelector('[data-kind="you"]')).toBeNull();
    expect(dom(inlineHTML('`@user` look', room)).querySelector('[data-kind="you"]')).toBeNull();
  });
  it('leaves @user to a member whose handle it is, as the engine resolves members first', () => {
    const named: MarkdownCtx = { mention: (h) => (h.toLowerCase() === 'user' ? { id: 'user', name: 'user' } : null), you: true };
    const d = dom(inlineHTML('@user hi', named));
    expect(d.querySelector('[data-kind="you"]')).toBeNull();
    expect(d.querySelector('[data-kind="mention"]')?.getAttribute('data-mention')).toBe('user');
  });
  it('knows a message that addresses the person, and only that message (the kit\'s Bubble carries its wash)', () => {
    expect(addressesYou('Done.\n\n@user, should nina go ahead?', room)).toBe(true);
    expect(addressesYou('@nina, go ahead.', room)).toBe(false);
    expect(addressesYou('@user, look', ctx)).toBe(false);
  });
  it('keeps the mark as a reply grows, and flashes it once as it arrives (the class the CSS animates; none under reduced motion)', async () => {
    const root = markdown('Working on it.', room);
    expect(root.hasAttribute('data-to-you')).toBe(false);
    streamMarkdown(root, 'Working on it.\n\n@user, ready?', room, { animate: false });
    expect(root.hasAttribute('data-to-you')).toBe(true);
    const { arrive } = await import('./md-view');
    arrive(root);
    expect(root.hasAttribute('data-arrived')).toBe(true);
    root.dispatchEvent(new Event('animationend'));
    expect(root.hasAttribute('data-arrived')).toBe(false);
  });
});

/* The mention rule has one copy, apps/shared/data/room-mentions.json, which the host's scanner (src-tauri/src/rooms/mentions.rs, its
   test `the_scanner_is_the_data_files_rule`) and this renderer both read. The cases below are the host's own, so the two scanners are
   held to the same answers. */
describe('the mention rule is the shared file’s, and scans as the host’s scanner does', () => {
  it('takes the pattern, the room’s words and the person’s handle from the file', () => {
    expect(rule.version).toBe(1);
    expect(MENTION_SOURCE).toBe(rule.pattern);
    expect(rule.ignore_case).toBe(true);
    expect(EVERYONE_HANDLES).toEqual(rule.everyone);
    expect(HUMAN_HANDLE).toBe(rule.user);
  });
  it('matches handles as the engine matches them', () => {
    expect(mentionHandles('@Kai and @nina, ask @KAI')).toEqual(['kai', 'nina']);
    expect(mentionHandles('@kai. then')).toEqual(['kai.']);
    expect(mentionHandles('mail a@b.com')).toEqual(['b.com']);
    expect(mentionHandles('@@moss')).toEqual(['moss']);
    expect(mentionHandles('@-x @_y @ z @')).toEqual([]);
    expect(mentionHandles('@a:b-c_d.e')).toEqual(['a:b-c_d.e']);
    expect(mentionHandles('é@kai')).toEqual(['kai']);
  });
  it('addresses the person by @user unless a member holds it', () => {
    const room = (handles: string[]): MarkdownCtx => ({ mention: (h) => (handles.includes(h.toLowerCase()) ? { id: h, name: h } : null), you: true });
    expect(addressesYou('@user can you check?', room(['kai', 'nina']))).toBe(true);
    expect(addressesYou('Thanks @User.', room(['kai']))).toBe(false);
    expect(addressesYou('thanks @USER', room(['kai']))).toBe(true);
    expect(addressesYou('@all done', room(['kai']))).toBe(false);
    expect(addressesYou('the user wants it', room(['kai']))).toBe(false);
    expect(addressesYou('@user hi', room(['user', 'kai']))).toBe(false);
  });
  it('finds the outsiders the host finds', () => {
    const known = ['kai', 'nina', 'moss', 'nimbus'].map((handle) => ({ handle }));
    const members = [{ handle: 'kai' }, { handle: 'nina' }];
    expect(mentionsOutside('@moss please confirm, @kai too', members, known).map((b) => b.handle)).toEqual(['moss']);
    expect(mentionsOutside('@nobody @all @everyone @user', members, known)).toEqual([]);
    expect(mentionsOutside('@nimbus. and @Moss', members, known).map((b) => b.handle)).toEqual(['moss']);
  });
});
