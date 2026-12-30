// The mail service is one door (src/services/emailService.ts) over files by
// subject (src/services/email/). Two rules keep it that way: nobody else imports
// a subject file, and a subject file never imports the door (that is a cycle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', 'src', 'e2e'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.tsx?$/.test(f));
const importsOf = (f) => [...readFileSync(f, 'utf8').matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const inside = (f) => f.startsWith('src/services/email/');

test('only the door imports the subject files', () => {
  const offenders = files.filter((f) => !inside(f) && f !== 'src/services/emailService.ts' && importsOf(f).some((i) => /services\/email\//.test(i)));
  assert.deepEqual(offenders, [], "import from '@/services/emailService'");
});

test('no subject file imports the door', () => {
  const own = files.filter(inside);
  assert.ok(own.length > 10, 'the subject files were found');
  assert.deepEqual(own.filter((f) => importsOf(f).some((i) => /emailService$/.test(i))), []);
});
