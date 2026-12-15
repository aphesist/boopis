// @vitest-environment node
/* The copy check (tests/copy/copy-check.mjs; docs/kit/RULES.md section 7): the app's words pass, and each rule fires on the defect it
   guards. Blocking: it runs in `pnpm test`, the ui job of CI. */
import { describe, expect, it } from 'vitest';
import { ALLOW, scanCopy, scanSource } from '../tests/copy/copy-check.mjs';

const checks = (src: string, rel = 'modules/x/x.ts'): string[] => scanSource(src, rel).map((f) => f.check);

describe('the copy check', () => {
  it('finds nothing in the app, its error catalog or its providers catalogue', () => {
    const found = scanCopy();
    expect(found.map((f) => `${f.file}:${f.line} ${f.check} ${f.text}`)).toEqual([]);
  });
  it('fails on a seeded bad string for each rule', () => {
    expect(checks(`kit.html.emptyState({ text: 'Nothing here yet. Ask ' + b.name + ' something.' })`)).toContain('copy.sentences');
    expect(checks(`({ label: 'Climb to Fable', sub: 'Fable bills usage credits from the first request on a Claude Pro plan, which is why it stays off' })`)).toContain('copy.words');
    expect(checks(`({ sub: 'No reviewer yet, so checks hold actions.' })`)).toContain('copy.so');
    expect(checks(`kit.iconButton({ icon: 'waveform', label: 'Talk: set up a voice model first' })`)).toContain('copy.colons');
    expect(checks(`({ sub: 'Setup: the model: Opus' })`)).toContain('copy.colons');
    expect(checks(`({ hint: 'A one-time code (text message, email or an app).' })`)).toContain('copy.parens');
    expect(checks(`({ sub: 'Kept in GNOME Keyring or KWallet.' })`)).toContain('copy.env');
    expect(checks(`kit.notify('The engine running now was not started by boopis, so boopis leaves it running.')`)).toEqual(expect.arrayContaining(['copy.so', 'copy.words']));
    expect(checks(`const X_HINT = 'Click or Enter opens its card. Esc closes it.';`)).toContain('copy.sentences');
    expect(checks(`const html = '<span aria-label="Open it. Then close it.">x</span>';`)).toContain('copy.sentences');
    expect(checks(`function f() { return 'This list is out of date. Sources gives the reason for each.'; }`)).toContain('copy.sentences');
  });
  it('passes the good counterparts, the log, contracts, and Diagnostics naming the renderer', () => {
    expect(checks(`({ label: 'Cap per run', sub: 'Pauses and asks you when it’s reached.', placeholder: 'No cap' })`)).toEqual([]);
    expect(checks(`({ label: 'Model', value: 'Opus' }); kit.html.selectorItem({ label: 'Model: Opus' })`)).toEqual([]);
    expect(checks(`log.warn('the plugin did not take the models, so this session cannot send. Really.', e)`)).toEqual([]);
    expect(checks(`export const contract = defineContract<O>({ summary: 'One thing. Another, so on.', props: { hint: 'the hint (one line): what it says' } });`)).toEqual([]);
    expect(checks(`({ sub: 'WebKitGTK’s own graphics report.' })`, 'modules/settings/diagnostics.ts')).toEqual([]);
  });
  it('keeps a short allowlist, each entry with its reason', () => {
    expect(ALLOW.length).toBeLessThanOrEqual(30);   // 30: Full access's meaning as O-S03 draws it
    for (const a of ALLOW) expect(a.why.length, a.text).toBeGreaterThan(10);
  });
});
