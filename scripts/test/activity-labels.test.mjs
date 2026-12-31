// Unit tests for the readable names of activity / audit codes (src/lib/activityLabels.ts).
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { actionLabel, actionCodesNamed, actionFilter } = await import('../../src/lib/activityLabels.ts');
const { getDictionary } = await import('../../src/i18n/dictionaries.ts');

const labels = Object.fromEntries(['en', 'tr', 'de'].map((l) => [l, getDictionary(l).activityActions]));

test('both spellings of a code have the same name; an unnamed code stays itself', () => {
  assert.equal(actionLabel(labels.en, 'auth.login'), 'Signed in');
  assert.equal(actionLabel(labels.en, 'USER_MERGE'), actionLabel(labels.en, 'user.merge'));
  assert.equal(actionLabel(labels.en, 'ADMIN_RESET_2FA'), actionLabel(labels.en, 'admin.reset_2fa'));
  assert.equal(actionLabel(labels.en, 'something.new'), 'something.new');
});

test('no two entries are the same code in different spelling', () => {
  const keys = Object.keys(labels.en).map((c) => c.toLowerCase().replace(/[._]/g, ''));
  assert.equal(new Set(keys).size, keys.length);
});

test('a name finds its codes in both stored spellings, whatever the accents', () => {
  assert.deepEqual(actionCodesNamed(labels.tr, 'GIRIS YAPTI').filter((c) => c === 'auth.login'), ['auth.login']);
  const merged = actionCodesNamed(labels.en, 'people merged');
  assert.ok(merged.includes('user.merge') && merged.includes('USER_MERGE'));
  assert.deepEqual(actionCodesNamed(labels.en, '  '), []);
});

test('the filter keeps the search by a piece of the code', () => {
  assert.deepEqual(actionFilter(labels.en, 'auth.log'), { OR: [{ action: { contains: 'auth.log' } }] });
  assert.equal(actionFilter(labels.en, 'signed in').OR.length, 2);
});

test('every configuration event has a name in every language', async () => {
  const { CONFIG_AUDIT_EVENTS } = await import('../../src/lib/events/subscribers/configAudit.ts');
  for (const l of ['en', 'tr', 'de']) for (const code of CONFIG_AUDIT_EVENTS) assert.notEqual(actionLabel(labels[l], code), code, `${l} ${code}`);
});
