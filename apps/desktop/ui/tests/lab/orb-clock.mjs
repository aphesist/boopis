export async function clockedContext(browser, options, setup) {
  const ctx = await browser.newContext(options);
  await ctx.clock.install({ time: 0 });
  await ctx.clock.pauseAt(1000);
  await setup(ctx);
  return ctx;
}

export function whereOf(e, frames = 4) {
  const at = String(e && e.stack || '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, frames).map((l) => l.trim().replace(/\(?(file:\/\/)?\/[^)\s]*\/(?=[^/]+:\d+:\d+\)?$)/, '('));
  return String(e && e.message || e).split('\n')[0] + (at.length ? ' | ' + at.join(' < ') : '');
}
