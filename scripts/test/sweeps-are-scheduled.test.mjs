// Three sweeps ran only when an admin opened GET /api/cron: when the cron moved to the
// queue (#1677) they got no job, and nothing noticed. Every function that route can run
// must also be reached from a job in src/jobs/ or src/lib/jobs/.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const jobs = ['src/jobs/', 'src/lib/jobs/']
  .flatMap((d) => readdirSync(new URL(d, root)).filter((f) => f.endsWith('.ts')).map((f) => code(read(d + f))))
  .join('\n');

test('whatever GET /api/cron runs also has a job', () => {
  const ran = new Set([...code(read('src/app/api/cron/route.ts')).matchAll(/\b((?:send|check|sweep|expire|dispatch|run|purge|prune|queue)[A-Z]\w*)\(/g)].map((m) => m[1]));
  assert.ok(ran.size > 15, `only ${ran.size} sweeps found: the pattern no longer reads the route`);
  assert.deepEqual([...ran].filter((name) => !new RegExp(`\\b${name}\\b`).test(jobs)), []);
});
