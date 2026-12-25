// A key read off a namespace is not a namespace read (#4069).
//
// scripts/i18n-scopes.mjs collects every `.name` in the client module graph and
// keeps the names that are namespaces. `t.cookies.analytics` (the consent
// banner's toggle label) therefore put the whole `analytics` namespace — 6 KB
// of admin dashboard copy — into the ROOT shell, i.e. into the HTML of every
// page, the signed-out landing and /auth/signin that the weekly stress run
// hammers included. A name that directly follows a namespace is one of its keys.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function shell(generated) {
  const block = /SHELL_NAMESPACES: readonly string\[\] = (\[[^\]]*\])/.exec(generated);
  assert.ok(block, 'SHELL_NAMESPACES is missing from scopes.generated.ts');
  return new Set([...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

test('the root shell does not carry a namespace that is only ever read as another namespace’s key', () => {
  execFileSync(process.execPath, ['scripts/i18n-scopes.mjs'], { stdio: 'pipe' });
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  const root = shell(generated);
  assert.ok(
    !root.has('analytics'),
    'the root shell ships `analytics` again — run `node scripts/i18n-scopes.mjs --why=analytics`',
  );
  // #4131: the meeting chrome reads its own small namespace, not the scheduler's,
  // and the feedback widget's privacy line is a key of `feedback`.
  for (const heavy of ['meetings', 'privacy']) {
    assert.ok(!root.has(heavy), `the root shell ships \`${heavy}\` again — run \`node scripts/i18n-scopes.mjs --why=${heavy}\``);
  }
  assert.ok(root.has('meetingRoom'), 'the root shell lost `meetingRoom`, which the meeting launcher reads');
  // The banner still gets the namespace it really reads.
  assert.ok(root.has('cookies'), 'the root shell lost `cookies`, which the consent banner reads');
});

test('a real namespace read survives the rule', () => {
  const generated = readFileSync('src/i18n/scopes.generated.ts', 'utf8');
  // /admin/analytics reads `t.analytics` off the dictionary root.
  const block = /'admin\/analytics': (\[[^\]]*\])/.exec(generated);
  assert.ok(block, 'the admin/analytics scope is missing');
  assert.match(block[1], /'analytics'/, 'admin/analytics lost the namespace it renders');
});
