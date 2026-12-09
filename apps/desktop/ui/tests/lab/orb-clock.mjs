/* The lab's page clock: installed at 0 and paused at 1000 before anything else is set up, so the real time the setup takes
   (a loaded machine: over a second) cannot put the pause in the past. `setup` runs after the pause. */
export async function clockedContext(browser, options, setup) {
  const ctx = await browser.newContext(options);
  await ctx.clock.install({ time: 0 });
  await ctx.clock.pauseAt(1000);
  await setup(ctx);
  return ctx;
}

/** an error's message and its first stack frames on one line, so a harness error row names where it was thrown */
export function whereOf(e, frames = 4) {
  const at = String(e && e.stack || '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, frames).map((l) => l.trim().replace(/\(?(file:\/\/)?\/[^)\s]*\/(?=[^/]+:\d+:\d+\)?$)/, '('));
  return String(e && e.message || e).split('\n')[0] + (at.length ? ' | ' + at.join(' < ') : '');
}
