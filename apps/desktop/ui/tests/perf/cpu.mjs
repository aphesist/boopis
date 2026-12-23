import { readFileSync, readdirSync } from 'node:fs';

const tasksOf = (pid) => { try { return readdirSync(`/proc/${pid}/task`); } catch { return []; } };

export function cpuSeconds(pids) {
  const out = { main: 0, worker: 0, other: 0 };
  for (const pid of pids) {
    for (const tid of tasksOf(pid)) {
      try {
        const s = Number(readFileSync(`/proc/${pid}/task/${tid}/schedstat`, 'utf8').split(' ')[0]) / 1e9;
        const name = readFileSync(`/proc/${pid}/task/${tid}/comm`, 'utf8').trim();
        out[tid === String(pid) ? 'main' : /worker/i.test(name) && !/pool|foreground|jit/i.test(name) ? 'worker' : 'other'] += s;
      } catch { continue; }
    }
  }
  return out;
}

export async function chromiumCpu(browser) {
  const cdp = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const page = cpuSeconds(processInfo.filter((p) => p.type === 'renderer').map((p) => p.id));
    const rest = cpuSeconds(processInfo.filter((p) => p.type !== 'renderer').map((p) => p.id));
    return { ...page, host: rest.main + rest.worker + rest.other };
  } finally { await cdp.detach(); }
}
