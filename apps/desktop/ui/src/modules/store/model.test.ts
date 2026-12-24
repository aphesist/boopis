import { describe, expect, it } from 'vitest';
import fixtures from '../../../../../shared/data/store.fixtures.json';
import type { InstallPlan, StoreItem, UpdateDiff } from '../../data';
import { ageWords, byKind, countsWords, endWord, errorText, freshness, goneWords, hostsWords, markRef, needsWord, remoteUrl, repairedWords, reviewSpec, rowLine, sourceState, stateOf, takenDownWords, TIER_WORDS } from './model';

const FX = fixtures as unknown as { items: StoreItem[]; plans: InstallPlan[]; diffs: UpdateDiff[] };
const plan = (id: string): InstallPlan => FX.plans.find((p) => p.item_id === id) as InstallPlan;

describe('the store\'s words', () => {
  it('says the tier in words', () => { expect(TIER_WORDS).toEqual({ recommended: 'Recommended by boopis', verified: 'Verified by its source', 'not-reviewed': 'Not reviewed' }); });
  it('says undeclared egress is not known, never none', () => {
    expect(hostsWords({ basis: 'unknown', hosts: [] })).toBe('The publisher didn’t say which hosts it reaches.');
    expect(hostsWords({ basis: 'declared', hosts: ['a.example'] })).toMatch(/not enforced/);
    expect(hostsWords({ basis: 'loopback', hosts: [] })).toBe('This computer only.');
  });
  it('says how old a copy is, and unknown when it has no time', () => {
    expect(ageWords('2026-11-21T07:00:00Z', Date.parse('2026-11-21T10:00:00Z'))).toBe('3 hours ago');
    expect(ageWords(null)).toBe('not known');
    expect(freshness({ offline: true, stale: true, refreshed_at: '2026-11-20T10:00:00Z' }, Date.parse('2026-11-21T10:00:00Z'))).toMatch(/offline.*24 hours ago/);
  });
  it('removed wins, then update, then installed', () => {
    const rec = { item_id: 'a:b' } as never;
    expect(stateOf({ id: 'a:b', removed: { reason: 'x', by: 'source' } }, [], [])).toBe('removed');
    expect(stateOf({ id: 'a:b', removed: null }, [rec], [{ item_id: 'a:b', status: 'available' } as never])).toBe('update');
    expect(stateOf({ id: 'a:b', removed: null }, [rec], [])).toBe('installed');
    expect(stateOf({ id: 'a:b', removed: null }, [], [])).toBeNull();
    expect(stateOf({ id: 'a:b', removed: { reason: 'x', by: 'source' } }, [rec], [{ item_id: 'a:b', status: 'available' } as never])).toBe('removed');
    expect(stateOf({ id: 'a:b', removed: null }, [{ item_id: 'a:b', kill_listed: true } as never], [])).toBe('removed');
  });
  it('shows a source with unverified terms as off, with the reason', () => {
    const s = sourceState({ id: 'anthropic', label: 'x', kinds: [], fetch: 'git-repo', default_tier: 'verified', default_on: false, user_added: false, engine_origin: false, terms: 'unverified', note: 'Terms not read.', enabled: false });
    expect(s.word).toBe('off'); expect(s.text).toMatch(/Off until its terms are checked/);
  });
  it('counts components, and says unknown before staging', () => {
    expect(countsWords({ known: false, skills: 0, commands: 0, agents: 0, hooks: 0, mcp_servers: 0, modules: 0, scripts: 0, python: 0 })).toMatch(/Not known/);
    expect(countsWords({ known: true, skills: 2, commands: 0, agents: 0, hooks: 1, mcp_servers: 0, modules: 0, scripts: 0, python: 0 })).toBe('2 skills, 1 hook');
  });
});

describe('the review card', () => {
  it('is a connector card with a hold, the hash, the sessions notice and the consent items', () => {
    const p = plan('boopis:firecrawl');
    const spec = reviewSpec({ ...p, sessions_open: 2 });
    expect(spec.kind).toBe('connector');
    expect(spec.submit).toMatchObject({ hold: true });
    expect(spec.review?.details).toContainEqual(['Plan hash', p.plan_hash]);
    expect(spec.effect).toContain('Takes effect in new sessions, not the 2 sessions running now.');
    for (const c of p.consent) expect(spec.review?.allows).toContainEqual([c.text]);
    expect(spec.review?.runs.map((r) => r.command)).toEqual(p.code_runs.map((r) => r.command));
    expect(spec.review?.files.length).toBe(p.files_written.length);
    expect(JSON.stringify(spec)).not.toMatch(/hermes/i);
  });
  it('warns first and strongly for an engine plugin and for an item nobody reviewed', () => {
    const p = plan('engine-plugins:example-metrics');
    const rows = reviewSpec(p).review?.first ?? [];
    expect(rows[0]?.[0]).toBe('Read this first');
    expect(rows.some(([, t]) => /outside/i.test(t ?? ''))).toBe(true);
    const unreviewed = reviewSpec({ ...plan('boopis:firecrawl'), tier: 'not-reviewed', warnings: [{ code: 'unreviewed', level: 'strong', text: 'Nobody has reviewed this item.' }] });
    expect(unreviewed.review?.first[0]).toEqual(['Read this first', 'Nobody has reviewed this item.']);
  });
  it('what a command in it deletes under the home folder is said first, by name and with its files', () => {
    const p = plan('boopis:firecrawl');
    const said = (text: string, path: string): { level: 'caution'; text: string; path: string } => ({ level: 'caution', text, path });
    const first = reviewSpec({ ...p, scan: { ...p.scan, verdict: 'caution', findings: [said('this file has a command that deletes ~/.config/demo', 'INSTALL.md'), said('scripts/x.sh: has a command that deletes ~/.config/demo', 'scripts/x.sh'), said('2 files were not checked to the end', ''), said('9 more findings are not shown', ''), said('this file pipes a download into a shell', 'INSTALL.md')] } }).review?.first ?? [];
    expect(first[0]).toEqual(['A command in it deletes ~/.config/demo', 'In INSTALL.md and scripts/x.sh.']);
    expect(first.slice(1, 3)).toEqual([['2 files were not checked to the end.'], ['9 more findings are not shown.']]);
    expect(first.filter(([l]) => l.includes('deletes')).length).toBe(1);
  });
  it('warns plainly for a hosted connector, in the plan and never hidden', () => {
    const p = { ...plan('boopis:firecrawl'), pinned: { type: 'version' as const, value: '1', repo: 'remote:https://mcp.example.com/' }, warnings: [] };
    const rows = reviewSpec(p).review?.first ?? [];
    expect(rows[0]?.[0]).toBe('Take care');
    expect(rows[0]?.[1]).toContain('can change without a new version');
  });
  it('asks for a key as a secret field and for the restart choice while a turn runs', () => {
    const p = { ...plan('boopis:firecrawl'), sessions_open: 1 };
    const spec = reviewSpec(p);
    if (p.secrets.length) {
      const first = p.secrets[0];
      expect(spec.schema.properties?.[first?.id ?? '']?.['x-secret']).toBe(true);
      expect(spec.schema.properties?.['restart']).toBeDefined();
    }
  });
  it('an update of something with hooks says they stop now, also when only the old version had them', () => {
    const d = FX.diffs.find((x) => x.status === 'available') as UpdateDiff;
    const p = { ...plan('boopis:firecrawl'), sessions_open: 2, components: [] }, hooked = { ...p, components: [{ type: 'hook' as const, name: 'PreToolUse' }] };
    const stops = 'Its hooks stop now, and the new version takes effect in new sessions.';
    expect(reviewSpec(hooked, { update: { ...d, changes: [] } }).effect).toBe(stops);
    expect(reviewSpec(p, { update: { ...d, changes: [{ change: 'removed', type: 'hook', name: 'PreToolUse' }] } }).effect).toBe(stops);
    const change = (c: 'added' | 'changed'): UpdateDiff => ({ ...d, changes: [{ change: c, type: 'hook', name: 'PreToolUse' }] });
    expect(reviewSpec(hooked, { update: change('changed') }).effect).toBe(stops);
    expect(reviewSpec(hooked, { update: change('added') }).effect, 'the installed version has no hook to stop').toBe('Takes effect in new sessions, not the 2 sessions running now.');
    expect(reviewSpec(p, { update: { ...d, changes: [] } }).effect).toBe('Takes effect in new sessions, not the 2 sessions running now.');
    expect(reviewSpec(hooked).effect).toBe('Takes effect in new sessions, not the 2 sessions running now.');
  });
  it('a rebuilt list says how many could not be listed', () => {
    expect(repairedWords({ restored: ['a'], unknown: [] })).toBe('1 item listed again.');
    expect(repairedWords({ restored: ['a', 'b'], unknown: ['c'] })).toBe('2 items listed again, 1 could not be.');
  });
  it('taking a plugin away says its hooks stop now', () => {
    expect(goneWords('plugin')).toBe('Any hooks stop now, the rest from the next session.');
    expect(goneWords('mod')).toBe('Any hooks stop now, the rest from the next session.');
    expect(goneWords('skill')).toBe('Gone from the next session.');
    expect(takenDownWords('plugin', 'Withdrawn', true)).toBe('Withdrawn, and it can’t be installed. Any hooks stop now, the rest from the next session.');
    expect(takenDownWords('connector', 'Withdrawn', true)).toBe('Withdrawn, and it can’t be installed and is off from the next session.');
    expect(takenDownWords('plugin', 'Withdrawn', false)).toBe('Withdrawn, and it can’t be installed.');
  });
  it('leads an update with what changed and says when it reaches further', () => {
    const d = FX.diffs.find((x) => x.status === 'available') as UpdateDiff;
    const rows = reviewSpec(plan('boopis:firecrawl'), { update: d }).review?.first ?? [];
    expect(rows.some(([l]) => l === 'Changes')).toBe(true);
    expect(rows.some(([l]) => l === 'Reaches further')).toBe(d.widened);
  });
});

describe('what a person reads before an install', () => {
  it('says once when it takes effect, and shows every command as it runs', () => {
    const p = plan('boopis:firecrawl'), spec = reviewSpec(p);
    expect(JSON.stringify(spec.review)).not.toContain('takes effect in new sessions');
    expect(spec.effect).toContain('Takes effect in new sessions');
    expect(spec.review?.runs[0]?.command).toBe('npx -y firecrawl-mcp@3.40.0');
  });
  it('says a hook once, with its whole command, and a finding once with how often', () => {
    const p = plan('boopis:firecrawl'), hook = { what: 'hook' as const, command: 'python3 check.py', where: 'outside-sandbox' as const, detail: 'runs on Stop' };
    const same = { ...p.scan, verdict: 'caution' as const, findings: [1, 2, 3].map(() => ({ level: 'info' as const, text: 'is a script' })) };
    const r = reviewSpec({ ...p, code_runs: [hook], consent: [{ id: 'add-skills', text: 'Add 1 skill.', runs_code: false }, { id: 'run-1', text: 'Run the hook `python3 check.py`.', runs_code: true }, { id: 'run-2', text: 'Kept.', runs_code: true }], scan: same }).review;
    expect(r?.allows.slice(0, 2)).toEqual([['Add 1 skill.'], ['Kept.']]);
    expect(r?.runs).toEqual([{ what: 'Hook, on this computer, outside the sandbox. Runs on Stop', command: 'python3 check.py' }]);
    expect(r?.checked).toContainEqual(['Check of its files', 'Needs a closer look: is a script (3 times)']);
  });
  it('says what nobody checked', () => {
    const p = { ...plan('boopis:firecrawl'), tier: 'not-reviewed' as const };
    expect(reviewSpec(p).review?.checked.map(([l]) => l)[0]).toBe('Not reviewed');
    expect(reviewSpec(p).review?.checked).toContainEqual(['Check of its files', 'Not checked']);
  });
});

describe('how an item reads in a list', () => {
  const item = (id: string): StoreItem => FX.items.find((i) => i.id === id) as StoreItem;
  it('says what it is, by whom, a missing review, then its summary', () => {
    expect(rowLine(item('github:example-org/changelog-skills'))).toBe('Skill by example-org · not reviewed · ' + item('github:example-org/changelog-skills').summary);
    expect(rowLine(item('anthropic:example-lint-kit'))).toMatch(/^Plugin by Example Org · A plugin/);
  });
  it('says a publisher whose name is the title once, by the title', () => {
    expect(rowLine(item('boopis:firecrawl'))).toMatch(/^Connector · Scrape/);
  });
  it('says what an item needs: keys it cannot do without, or that it will not be installed', () => {
    expect(needsWord({ secrets: [{ id: 'k', title: 'Key', optional: false }], pinned: { type: 'version', value: '1' }, removed: null })).toBe('needs a key');
    expect(needsWord({ secrets: [{ id: 'a', title: 'A', optional: false }, { id: 'b', title: 'B', optional: false }, { id: 'c', title: 'C', optional: true }], pinned: { type: 'version', value: '1' }, removed: null })).toBe('needs 2 keys');
    expect(needsWord({ secrets: [{ id: 'k', title: 'Key', optional: true }], pinned: { type: 'version', value: '1' }, removed: null })).toBe('');
    expect(needsWord({ secrets: [], pinned: null, removed: null })).toBe('not pinned');
    expect(needsWord({ secrets: [], pinned: { type: 'version', value: '1' }, removed: { reason: 'x', by: 'source' } })).toBe('taken down');
  });
  it('ends a row with its state first, then what it needs', () => {
    const keyed = { secrets: [{ id: 'k', title: 'Key', optional: false }], pinned: { type: 'version' as const, value: '1' }, removed: null };
    expect(endWord(keyed, 'installed')).toEqual({ word: 'installed', tone: null });
    expect(endWord(keyed, 'update')).toEqual({ word: 'update', tone: 'busy' });
    expect(endWord(keyed, 'removed')).toEqual({ word: 'taken down', tone: 'attention' });
    expect(endWord(keyed, null)).toEqual({ word: 'needs a key', tone: null });
  });
  it('groups by kind in the kind filter\'s order, each keeping the host\'s order', () => {
    const g = byKind(FX.items);
    expect(g.map((x) => x.label)).toEqual(['Skills', 'Connectors', 'Plugins', 'Mods', 'Engine plugins']);
    expect(g[0]?.items.map((i) => i.id)).toEqual(FX.items.filter((i) => i.kind === 'skill').map((i) => i.id));
    expect(byKind([])).toEqual([]);
  });
  it('draws the tile from the item\'s own evidence: a curated connector\'s collection id, a hosted one\'s address', () => {
    expect(markRef(item('boopis:firecrawl'))).toMatchObject({ name: 'Firecrawl', kind: 'connector', collection: 'firecrawl' });
    expect(markRef(item('boopis:release-notes'))).toMatchObject({ publisher: 'Example Org', proven: true });
    expect(markRef({ ...item('local:focus-theme'), provenance: { ...item('local:focus-theme').provenance, namespace_proof: 'none' } }).proven).toBe(false);
    expect(markRef({ item_id: 'boopis:skills/pdf', kind: 'skill', source: 'boopis' })).toMatchObject({ publisher: null, proven: false });
    expect(markRef(item('boopis:release-notes')).collection).toBeNull();
    expect(markRef(item('mcp-registry:com.example/tickets')).collection).toBeNull();
    expect(remoteUrl({ type: 'version', value: 'hosted', repo: 'remote:https://mcp.notion.com/mcp' })).toBe('https://mcp.notion.com/mcp');
    expect(remoteUrl({ type: 'commit', value: 'abc', repo: 'https://github.com/x/y' })).toBeNull();
    expect(markRef({ item_id: 'boopis:notion', kind: 'connector', source: 'boopis', pinned: { type: 'version', value: 'hosted', repo: 'remote:https://mcp.notion.com/mcp' } })).toMatchObject({ name: 'notion', collection: 'notion', url: 'https://mcp.notion.com/mcp' });
  });
});

describe('a failure', () => {
  it('is the host’s own sentence, and boopis’s where there is none: never raw text', () => {
    expect(errorText({ code: 'hx.store.x', message: 'That source is off.' })).toBe('That source is off.');
    expect(errorText(null)).toMatch(/\.$/);
    for (const raw of ['Traceback: KeyError', { message: { detail: 'x' } }, { code: 'hx.store.x' }]) expect(errorText(raw)).toBe(errorText(null));
  });
});
