// Run: node --test scripts/test/e2e-failing-list.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { failingSpecs, MAX_LISTED, readFailing, renderFailingList } from '../e2e-failing-list.mjs';

const report = {
  suites: [
    {
      title: 'a.spec.ts',
      file: 'a.spec.ts',
      specs: [
        { title: 'passes', ok: true, file: 'a.spec.ts', line: 3 },
        { title: 'top `level`\nfails', ok: false, file: 'a.spec.ts', line: 9 },
      ],
      suites: [{ title: 'group', specs: [{ title: 'nested fails', ok: false, file: 'a.spec.ts', line: 20 }] }],
    },
  ],
};

test('only the specs that stayed red are named, with file, line and describe chain', () => {
  assert.deepEqual(failingSpecs(report), [
    '- `a.spec.ts:9` — top  level  fails',
    '- `a.spec.ts:20` — group › nested fails',
  ]);
  assert.deepEqual(failingSpecs({}), []);
  assert.deepEqual(failingSpecs(null), []);
});

test('no failure in the reports is said, never rendered as an empty list', () => {
  assert.match(renderFailingList([], 2), /No failing test in the 2 report/);
});

test('a long list is cut and says by how much', () => {
  const out = renderFailingList(Array.from({ length: MAX_LISTED + 4 }, (_, i) => `- t${i}`), 1);
  assert.match(out, new RegExp(`Failing \\(${MAX_LISTED + 4}, after retries\\)`));
  assert.match(out, /… and 4 more$/);
});

test('a missing directory is zero reports; a broken report is named', () => {
  assert.deepEqual(readFailing('/nonexistent-e2e-reports'), { failing: [], reports: 0 });
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-failing-'));
  writeFileSync(path.join(dir, '1.json'), JSON.stringify(report));
  writeFileSync(path.join(dir, '2.json'), '{"suites":');
  const { failing, reports } = readFailing(dir);
  assert.equal(reports, 2);
  assert.equal(failing.length, 3);
  assert.match(failing[2], /2\.json.*could not be read/);
});

// A push to main merges code the PR gate only partly tested (E2E_SCOPE=core),
// so its red run has to reach a person like every scheduled net does.
for (const [file, key, needs] of [
  ['e2e.yml', 'e2e-main', ['changes', 'build', 'e2e', 'isolation-gate', 'leak-matrix-flag-off']],
  ['ci.yml', 'ci-main', ['checks', 'demo-fidelity']],
]) {
  test(`${file} records a red push to main as a ci-alert issue`, () => {
    const workflow = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
    const start = workflow.indexOf('\n  main-alert:');
    assert.ok(start > -1, `${file} has no main-alert job`);
    const job = workflow.slice(start);
    assert.match(job, new RegExp(`needs: \\[${needs.join(', ')}\\]`));
    assert.match(job, /if: \$\{\{ !cancelled\(\) && github\.event_name == 'push' \}\}/);
    assert.match(job, /issues: write/);
    assert.match(job, new RegExp(`ALERT_KEY: ${key}\\n`));
    assert.match(job, /node scripts\/ci-alert-issue\.mjs/);
  });
}
