// /trust promises that the subprocessor list cannot fall behind the code
// (docs/trust/README.md). It had: six services were missing and the hosting row
// named a server retired months before. This compares the register with
// .env.example and with its prose twin. Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUBPROCESSORS, SUBPROCESSORS_UPDATED } from '../../src/lib/trust.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const envVars = new Set([...read('.env.example').matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
const register = read('docs/trust/subprocessors.md');

// Variables that look like the switch of an outside service but are not one, each with its reason.
const NOT_A_SUBPROCESSOR = {
  HEALTH_TOKEN: 'a token callers present to us',
  KLAVIYO_PRIVATE_API_KEY: 'a source we read from; nothing is sent back (docs/trust/subprocessors.md § Not subprocessors)',
  SUPPORT_GITHUB_TOKEN: 'GitHub, row 13: an issue draft carries no personal data (buildIssueDraft)',
};
// The same service under a second name.
const PART_OF = { JAAS_API_KEY_ID: 'jaas', EXPO_ACCESS_TOKEN: 'expoPush' };

test('every service .env.example can switch on has a register row', () => {
  const keys = [...envVars].filter((v) => /_(CLIENT_ID|APP_ID|API_KEY|API_KEY_ID|DSN|TOKEN)$/.test(v) || /^NEXT_PUBLIC_.*(KEY|DOMAIN|MEASUREMENT_ID)$/.test(v));
  assert.ok(keys.length >= 10, 'the variables were not read');
  const listed = new Set(SUBPROCESSORS.flatMap((s) => s.env));
  const ids = new Set(SUBPROCESSORS.map((s) => s.id));
  const missing = keys.filter((k) => !listed.has(k) && !NOT_A_SUBPROCESSOR[k] && !ids.has(PART_OF[k]));
  assert.deepEqual(missing, [], 'add a row to src/lib/trust.ts and docs/trust/subprocessors.md');
});

test('every variable a row names exists', () => {
  const unknown = SUBPROCESSORS.flatMap((s) => s.env).filter((v) => !envVars.has(v));
  assert.deepEqual(unknown, []);
});

test('the page and the prose register carry the same rows and the same date', () => {
  const rows = [...register.matchAll(/^\| (\d+) \| /gm)].map((m) => Number(m[1]));
  assert.deepEqual(rows, SUBPROCESSORS.map((_, i) => i + 1));
  assert.match(register, new RegExp(`Last updated: ${SUBPROCESSORS_UPDATED}`));
});
