import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasMeetings, roleHome } from './roleHome.ts';

// The app keeps its own copy of the web's role → dashboard rule; this keeps the
// two from drifting apart.
test('roleHome matches the web rule for every role', () => {
  const web = readFileSync(new URL('../../../../src/lib/roleHome.ts', import.meta.url), 'utf8');
  // Read from the web's file, so a role added there fails here until the app has it.
  const rules = [...web.matchAll(/role === '([A-Z]+)'\) return '([^']+)'/g)];
  assert.ok(rules.length >= 5);
  for (const [, role, path] of rules) assert.equal(roleHome(role), path, role);
  assert.ok(web.includes("return '/portal'"));
  assert.equal(roleHome('MENTEE'), '/portal');
});

test('only the two sides of a mentorship have meetings of their own', () => {
  assert.deepEqual(['MENTOR', 'MENTEE', 'ADMIN', 'COMPANY', 'AFFILIATE', null].map(hasMeetings), [true, true, false, false, false, false]);
});
