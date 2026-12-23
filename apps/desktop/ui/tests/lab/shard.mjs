export function parseShard(text) {
  const m = /^(\d+)\/(\d+)$/.exec(text);
  return m && +m[1] >= 1 && +m[1] <= +m[2] ? { shard: +m[1], of: +m[2] } : null;
}

export function shardArg(argv, tool) {
  const i = argv.indexOf('--shard');
  if (i < 0) return { shard: 1, of: 1 };
  const s = parseShard(argv[i + 1] ?? '');
  if (!s) { console.error(tool + ': --shard takes i/n with 1 <= i <= n, e.g. 2/4'); process.exit(2); }
  return s;
}

export const takeShard = (rows, { shard, of }) => rows.filter((_, k) => k % of === shard - 1);

export const goldenSlug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
