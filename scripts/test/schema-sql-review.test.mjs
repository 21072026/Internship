// The PR's half of the destructive-schema gate (#1515): the real Prisma diff and
// the real infra/schema-guard.sh, against a base schema FILE — no database.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LABEL, review, summary } from '../schema-sql-review.mjs';

const now = readFileSync('prisma/schema.prisma', 'utf8');

/** The verdict when main's schema was `before` and the branch's is today's. */
function against(before) {
  const dir = mkdtempSync(join(tmpdir(), 'schema-sql-test-'));
  try {
    const file = join(dir, 'base.prisma');
    writeFileSync(file, before);
    return review(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const MODEL = 'model Cohort {\n';
assert.ok(now.includes(MODEL));

test('a column the branch no longer has is a DROP, and destructive', () => {
  const r = against(now.replace(MODEL, `${MODEL}  goneSoon String?\n`));
  assert.match(r.sql, /DROP COLUMN `goneSoon`/);
  assert.equal(r.destructive, true);
});

test('a column the branch adds is not', () => {
  const line = /^model Cohort \{[\s\S]*?^\}/m.exec(now)[0].split('\n').find((l) => /^\s+\w+\s+(String|DateTime|Int)\?/.test(l) && !/@relation|Id\b/.test(l));
  assert.ok(line, 'Cohort has a plain optional column');
  const r = against(now.replace(line + '\n', ''));
  assert.match(r.sql, /ADD COLUMN/);
  assert.equal(r.destructive, false, r.log);
});

test('adding a value to a required enum is allowed, taking one away is not (#1244)', () => {
  const enumBody = /^enum MentorshipStatus \{\n/m;
  assert.match(now, enumBody);
  const added = against(now.replace(/^(enum MentorshipStatus \{[\s\S]*?)^\s+COMPLETED\b.*\n/m, '$1'));
  assert.match(added.sql, /MODIFY `status` ENUM/);
  assert.equal(added.destructive, false, added.log);
  assert.equal(against(now.replace(enumBody, 'enum MentorshipStatus {\n  GONE\n')).destructive, true);
});

test('a base that is no schema is an error, never "safe"', () => {
  assert.throws(() => against('model {'), /migrate diff failed/);
});

test('the summary leads with the verdict and names the way out', () => {
  assert.match(summary({ sql: 'X', destructive: false }), /Nothing in it destroys data/);
  assert.match(summary({ sql: 'X', destructive: true, acknowledged: false }), new RegExp(`❌[\\s\\S]*${LABEL}`));
  assert.match(summary({ sql: 'X', destructive: true, acknowledged: true }), /acknowledged/);
  assert.ok(summary({ sql: 'x'.repeat(100_000), destructive: false }).length < 70_000);
});
