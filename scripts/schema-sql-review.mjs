// The SQL a pull request's schema change will run, and whether any of it
// destroys data — asked before the merge (#1515).
//
// The question was only ever put on the server, mid-deploy: infra/schema-guard.sh
// reads the live database, and a "rename" that is really DROP + ADD stopped
// production for every commit behind it. This renders the same
// `prisma migrate diff` between the merge-base's schema and this one and hands
// the verdict to the SAME guard (GUARD_BASE_SCHEMA), so the two cannot disagree
// about what counts as destructive. No database is needed.
//
// It compares schema files, so it cannot see a live database that drifted from
// main; the guard on the server stays the last word.
//
// A destructive step is red until the PR carries the `migration:dangerous`
// label. The label is an acknowledgement in the PR, not a bypass on the server:
// the prod deploy still wants ALLOW_DESTRUCTIVE=1.
//
// Run: npm run check:schema-sql   (locally: against the merge-base with origin/main)
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveBase } from './check-schema-push-safety.mjs';

const SCHEMA = 'prisma/schema.prisma';
export const LABEL = 'migration:dangerous';
/** GitHub cuts a step summary at 1 MiB; a schema change is never near that, a broken diff may be. */
const MAX_SQL = 60_000;

const run = (cmd, args, env = {}) => spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });

/**
 * The guard's verdict on `prisma/schema.prisma` in `cwd` against `baseFile`:
 * `{ sql, destructive, log }`. Throws when the diff itself cannot be computed —
 * "no answer" must not read as "safe".
 */
export function review(baseFile) {
  const diff = run('npx', ['prisma', 'migrate', 'diff', '--from-schema-datamodel', baseFile, '--to-schema-datamodel', SCHEMA, '--script']);
  if (diff.status !== 0) throw new Error(`prisma migrate diff failed:\n${diff.stderr || diff.stdout}`);
  const guard = run('bash', ['infra/schema-guard.sh'], { GUARD_BASE_SCHEMA: baseFile, ALLOW_DESTRUCTIVE: '0' });
  // eslint-disable-next-line no-control-regex
  const log = `${guard.stdout}${guard.stderr}`.replace(/\x1b\[[0-9;]*m/g, '');
  return { sql: diff.stdout.trim(), destructive: guard.status !== 0, log };
}

/** The job summary: the verdict first, then the SQL. */
export function summary({ sql, destructive, acknowledged }) {
  const verdict = !destructive
    ? '✅ Nothing in it destroys data.'
    : acknowledged
      ? `⚠️ **It destroys data** — acknowledged with the \`${LABEL}\` label. The prod deploy will stop until an operator allows it (docs/migrations.md).`
      : `❌ **It destroys data.** A renamed field is a DROP + ADD here. Use expand / backfill / contract (docs/migrations.md), or add the \`${LABEL}\` label if it is meant.`;
  const shown = sql.length > MAX_SQL ? `${sql.slice(0, MAX_SQL)}\n-- … cut, ${sql.length} characters in all` : sql;
  return `## The SQL this schema change runs\n\n${verdict}\n\n\`\`\`sql\n${shown}\n\`\`\`\n`;
}

/** Does the PR carry the label right now? A failed lookup is a no. */
function acknowledgedOnPr() {
  const { PR_NUMBER, GITHUB_REPOSITORY } = process.env;
  if (!PR_NUMBER || !GITHUB_REPOSITORY) return false;
  const res = run('gh', ['api', `repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/labels`, '--jq', '.[].name']);
  return res.status === 0 && res.stdout.split('\n').includes(LABEL);
}

function main() {
  const base = resolveBase();
  if (base.error) {
    console.error(`schema SQL review FAILED — no base revision to compare against:\n${base.error.map((e) => `  • ${e}`).join('\n')}\nCheck out with full history, or set SCHEMA_PUSH_SAFETY_BASE.`);
    process.exit(1);
  }
  const before = run('git', ['show', `${base.sha}:${SCHEMA}`]);
  if (before.status !== 0) {
    console.error(`schema SQL review FAILED — cannot read ${SCHEMA} at ${base.sha.slice(0, 8)}.`);
    process.exit(1);
  }
  const dir = mkdtempSync(join(tmpdir(), 'schema-sql-'));
  let result;
  try {
    const baseFile = join(dir, 'base.prisma');
    writeFileSync(baseFile, before.stdout);
    result = review(baseFile);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (!result.sql || /^-- This is an empty migration/.test(result.sql)) {
    console.log(`schema SQL review OK — no SQL to run since ${base.ref} (${base.sha.slice(0, 8)}).`);
    return;
  }
  const acknowledged = result.destructive && acknowledgedOnPr();
  const text = summary({ ...result, acknowledged });
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
  if (result.destructive) console.log(result.log);
  if (result.destructive && !acknowledged) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
