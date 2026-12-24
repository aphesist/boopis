// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { labRoute } from '../../tests/lab/serve.mjs';
import { serve } from '../../tests/lib.mjs';

const at = mkdtempSync(join(tmpdir(), 'boopis-serve-'));
for (const d of ['dist', 'dist-old']) { mkdirSync(join(at, d)); writeFileSync(join(at, d, 'index.html'), d); }
afterAll(() => { rmSync(at, { recursive: true }); });
const status = (origin: string, path: string): Promise<number | undefined> => new Promise((ok, no) => {
  const u = new URL(origin);
  request({ host: u.hostname, port: u.port, path }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no).end();
});

describe('the test servers serve their folders and nothing beside them', () => {
  it('a folder next to the mount whose name starts the same is outside it', async () => {
    const s = await serve({ '/': join(at, 'dist') });
    try {
      expect(await status(s.origin, '/')).toBe(200);
      expect(await status(s.origin, '/../dist-old/index.html')).toBe(403);
      expect(await status(s.origin, '/%2e%2e/dist-old/index.html')).toBe(403);
    } finally { await s.close(); }
  });
  it('the lab\'s recorded frames stop at their folder, and a path that is not the lab\'s is not its to answer', () => {
    expect(labRoute('/__frames/session.frames.json')?.[0]).toBe(200);
    expect(labRoute('/__frames/%2e%2e/%2e%2e/lib.mjs')?.[0]).toBe(403);
    expect(labRoute('/index.html')).toBeNull();
  });
  it('a board route serves its own boards and never the folder beside them', () => {
    for (const own of ['/__boards/kit.css', '/__boards/k02/dockv7.js', '/__boards/k02/kit.css']) expect(labRoute(own)?.[0], own).toBe(200);
    for (const beside of ['/__boards/%2e%2e/src-k02/dockv7.js', '/__boards/k02/%2e%2e/src-onboarding/onboarding.css', '/__boards/onboarding/%2e%2e/src-k02/dockv7.js']) expect(labRoute(beside)?.[0], beside).not.toBe(200);
  });
});
