import { check, scenario } from './harness.mjs';

const MOCK = ['billing-api', 'proration', 'prorate', 'qwen3', 'cents/proration', '142 passed', 'src/billing', 'invoices-sample', 'bubblewrap', 'github', 'postgres', 'linear', 'sentry'];
const text = (page, sel) => page.evaluate((q) => [...document.querySelectorAll(q)].map((n) => n.textContent).join('\n'), sel);
const leaks = (t) => MOCK.filter((w) => t.toLowerCase().includes(w.toLowerCase()));

export async function liveSessions(env) {
  const s = scenario(env);
  await s.safe('live', async () => {
    const page = await s.fresh({ q: 'provider=live-replay&frames=session', settle: 1500 });
    const boot = await page.evaluate(() => ({ rows: document.querySelectorAll('#hx-list-session [data-kit~="ListRow"]').length, booting: document.getElementById('hx-app').classList.contains('is-booting'), dock: !!document.querySelector('#hx-dock .dk') }));
    check('live', 'boots on recorded frames with no console errors and lists the recorded sessions', page.errors.length === 0 && !boot.booting && boot.dock && boot.rows === 2, { errors: page.errors, ...boot });

    await page.keyboard.press('Control+i');
    await page.waitForTimeout(900);
    const panel = await text(page, '#hx-right');
    const want = { connectors: /fakemcp/i, environment: /\/work\/proj/, version: /Version\s*\d+\.\d+\.\d+/ };
    const missing = Object.entries(want).filter(([, re]) => !re.test(panel)).map(([k]) => k);
    const ungoverned = await page.evaluate(() => ({ governed: window.__hx.data().details.governance.get().governed, cap: !!document.querySelector('#hx-right [data-pane="cap"]') }));
    await page.evaluate(() => window.__hx.emit('hx:open-panel', { panel: 'changes', from: 'smoke' }));
    await page.waitForTimeout(500);
    const diff = await text(page, '#hx-right');
    if (!/a\.py/.test(diff)) missing.push('changes');
    if (ungoverned.governed || ungoverned.cap) missing.push('governance');
    check('live', 'the details pane shows the recorded session (connectors, environment, no cap for an ungoverned session), and its diff the changed files', missing.length === 0, { missing, ungoverned, panel: panel.slice(-700), diff: diff.slice(0, 300) });
    const cannot = await page.evaluate(() => ({ fork: (window.__hx.data().info.unavailable ?? {})['sessions.fork'] !== undefined, compact: window.__hx.data().details.can.get().compact }));
    check('live', 'the details pane says what it cannot do instead of pretending, in the person\'s words (no method names)', !/sessions\.|schedules\.|runNow|no price for/.test(panel) && (cannot.compact === false || !cannot.fork), { panel: panel.slice(0, 600), cannot });
    await page.evaluate(() => window.__hx.emit('hx:open-panel', { panel: 'context', from: 'smoke' }));
    await page.waitForTimeout(400);
    const compact = await page.evaluate(() => {
      const found = [...document.querySelectorAll('#hx-right button')].filter((b) => b.textContent.trim() === 'Compact conversation');
      return { count: found.length, disabled: found.every((b) => b.disabled) };
    });
    check('live', 'Compact conversation is disabled when this Hermes has no session.compress', compact.count === 1 && compact.disabled, compact);

    const session = await text(page, '.ss-view, #hx-list-session, #hx-right, [data-hx-composer]');
    check('live', 'the Sessions section shows no mock content', leaks(session).length === 0, leaks(session));

    const composer = await page.$('.ss-composer textarea, .ss-composer [contenteditable="true"], .ss-composer [role="textbox"]');
    check('live', 'the session composer is there', !!composer);
    if (composer) {
      await composer.click();
      await page.keyboard.type('round once per invoice');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1800);
    }
    const after = await page.evaluate(() => ({ asked: window.__hxReplay.requests.map((r) => r.method).filter((m) => m === 'prompt.submit').length, blank: !!document.querySelector('.ss-col [data-blank][data-kit~="AskCard"]'), question: document.body.textContent.includes('Keep the old alias?'), waits: window.__hx.data().waits.snapshot().filter((w) => w.kind === 'blank').length, dockAsks: window.__hx.dock().state.asks, tasks: document.querySelector('.ss-col [data-tasks]')?.textContent ?? '', todos: window.__hx.data().details.todos.get().length, output: (() => { const log = [...document.querySelectorAll('.ss-col [data-part="log"]')].pop(); log?.querySelector('.k7-disc__sum[aria-expanded="false"]')?.click(); return [...document.querySelectorAll('.ss-col [data-part="log"] [data-output] pre')].map((n) => n.textContent).join('\n'); })() }));
    check('live', 'a turn plays back: its blank is asked in the conversation and waits on you (a session\'s blank is the session\'s: the v7 dock carries your bots\' approvals only), its task list is on the turn in the thread, and its tool output is in its open work line', after.asked === 1 && (after.todos === 0 || /round once per invoice/i.test(after.tasks)) && after.blank && after.question && after.waits >= 1 && after.dockAsks === 0 && /\$ ship src\/a\.py/.test(after.output) && /PASS/.test(after.output), after);

    const dock = await text(page, '#hx-dock');
    check('live', 'the dock shows no mock content, and nothing in it is marked a preview', leaks(dock).length === 0 && !/Preview/.test(dock), { leaks: leaks(dock), preview: /Preview/.test(dock) });

    await page.keyboard.press('Alt+2');
    await page.waitForTimeout(700);
    const bots = await page.evaluate(() => ({
      note: document.querySelector('.bt-preview')?.textContent ?? '', rows: document.querySelectorAll('.bt-rows [data-kit~="ListRow"]:not(.bt-row--draft)').length,
      empty: document.querySelector('.bt-log [data-kit~="EmptyState"]')?.textContent?.includes('No bots yet.') && !!document.querySelector('.bt-log [data-action="new-bot"]'), attention: [...document.querySelectorAll('[role="tab"][data-value="bots"] .ui-dot[data-show]')].length
    }));
    check('live', 'the Bots tab is not a preview, lists no sample bot, and says so with New bot (nothing is made by itself)', bots.note === '' && bots.rows === 0 && bots.empty && bots.attention === 0, bots);
  });
  await s.close();
}
