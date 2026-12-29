// The sign-in pages ship only the dictionary namespaces they render (#2707).
//
// /auth/signin is one of the three paths the weekly stress test hammers, and it
// used to carry `account` (11.6 KB) and `mentor` (4.9 KB) for one shared key and
// one role literal. The scope scan is over-inclusive by design
// (scripts/i18n-scopes.mjs), so a stray `'mentor'` or `t.account.…` anywhere in
// the auth client graph silently puts them back. This test says so when it does.
//
// Since #4069 `auth` is split per page (NESTED in the script, like admin): the
// `auth` scope is only the chrome and /auth/signin ships `auth/signin`. The old
// single scope had grown `notifications` (32 KB) from /auth/partner-accept.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function scope(generated, id) {
  const block = new RegExp(`'${id.replace('/', '\\/')}': (\\[[^\\]]*\\]|\\[\\])`).exec(generated);
  assert.ok(block, `the ${id} scope is missing from scopes.generated.ts`);
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('the sign-in page scope carries only what sign-in renders', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  const signin = scope(generated, 'auth/signin');
  assert.ok(signin.includes('auth'), `auth/signin scope: ${signin.join(', ')}`);
  for (const heavy of ['account', 'mentor', 'notifications', 'programTemplates']) {
    assert.ok(!signin.includes(heavy), `the sign-in scope ships \`${heavy}\` again — run \`node scripts/i18n-scopes.mjs --why=${heavy} --scope=auth/signin\``);
  }
  // The chrome renders nothing of its own, so it ships nothing.
  assert.deepEqual(scope(generated, 'auth'), []);
});

test('the shell carries no namespace pulled in by a capability, route or event name', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const shell = /SHELL_NAMESPACES: readonly string\[\] = (\[[^\]]*\])/.exec(readFileSync('src/i18n/scopes.generated.ts', 'utf8'));
  assert.ok(shell, 'SHELL_NAMESPACES is missing');
  const names = [...shell[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  // Each came from src/lib/verticals.ts, publicRoutes.ts, analyticsEvents.ts or
  // textLimits.ts, none of which reads the dictionary (#4069), or is a key read
  // through a local name such as `const n = t.publicNav` (#4368).
  for (const ns of ['projects', 'placements', 'documents', 'mentor', 'company', 'goals', 'guidance', 'dashboard', 'contact', 'forCompanies']) {
    assert.ok(!names.includes(ns), `the shell ships \`${ns}\` again — run \`node scripts/i18n-scopes.mjs --why=${ns} --scope=shell\``);
  }
});

test('a key read through a local alias of a namespace does not ship the namespace it is named like (#4368)', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  const feedback = scope(generated, 'meeting-feedback');
  // `const f = t.meetingFeedback; f.privacy`: the first is a read, the second a key.
  assert.ok(feedback.includes('meetingFeedback'), feedback.join(', '));
  assert.ok(!feedback.includes('privacy'), feedback.join(', '));
});
