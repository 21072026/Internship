// A setting an admin can save must change something. `weeklyDigest` and
// `supportEmail` sat in the settings form for months with no code reading them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '../../src');
// Where a key is declared, stored or shown — none of that is using it.
const NOT_READERS = [/^lib\/settings(Write)?\.ts$/, /^i18n\//, /^app\/admin\//, /^app\/api\/admin\/settings\//, /^components\/admin\//];

// The password policy takes the whole settings map and picks its keys as properties.
const READ_AS_PROPERTY = {
  passwordMinLength: 'lib/passwordPolicyRule.ts',
  passwordRequireUpper: 'lib/passwordPolicyRule.ts',
  passwordRequireLower: 'lib/passwordPolicyRule.ts',
  passwordRequireDigit: 'lib/passwordPolicyRule.ts',
  passwordRequireSymbol: 'lib/passwordPolicyRule.ts',
  breachedPasswordCheck: 'lib/password.ts',
};

function keysOf() {
  const text = readFileSync(join(SRC, 'lib/settings.ts'), 'utf8');
  const start = text.indexOf('export const SETTING_DEFAULTS = {');
  return [...text.slice(start, text.indexOf('\n}', start)).matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
}

test('every setting is read by the code it is meant to change', () => {
  const keys = keysOf();
  assert.ok(keys.length > 50, 'the key list was not found');
  const code = readdirSync(SRC, { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.tsx?$/.test(f) && !NOT_READERS.some((r) => r.test(f)))
    .map((f) => readFileSync(join(SRC, f), 'utf8'))
    .join('\n');
  // The key as a string is how every resolver is asked for it.
  const unread = keys.filter((k) =>
    READ_AS_PROPERTY[k]
      ? !new RegExp(`\\b${k}\\b`).test(readFileSync(join(SRC, READ_AS_PROPERTY[k]), 'utf8'))
      : !new RegExp(`['"]${k}['"]`).test(code),
  );
  assert.deepEqual(unread, []);
});
