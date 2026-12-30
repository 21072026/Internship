// Unit tests for the stored key of an e-mailed reply — src/lib/inboundMessageKey.ts.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
//
// The key must fit Message.inboundMessageId (VARCHAR(191)) whatever the mail
// server sent, and must still tell two long ids apart: it is the guard against
// storing the same mail twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { inboundMessageKey } = await import('../../src/lib/inboundMessageKey.ts');

const COLUMN = 191;

test('an ordinary Message-ID is stored as it came, trimmed', () => {
  assert.equal(inboundMessageKey(' <a1@mail.example> '), '<a1@mail.example>');
});

test('no Message-ID gives no key', () => {
  for (const none of [undefined, null, '', '   ']) assert.equal(inboundMessageKey(none), null);
});

test('an id exactly as long as the column is kept, so rows already stored still match', () => {
  const id = 'x'.repeat(COLUMN);
  assert.equal(inboundMessageKey(id), id);
});

test('a longer id fits the column and gives the same key every time', () => {
  for (const length of [COLUMN + 1, 998]) {
    const key = inboundMessageKey('x'.repeat(length));
    assert.ok(key.length <= COLUMN, `${key.length} characters`);
    assert.equal(inboundMessageKey('x'.repeat(length)), key);
  }
});

test('two long ids that differ only at the end get different keys', () => {
  const start = `<${'x'.repeat(COLUMN)}`;
  assert.notEqual(inboundMessageKey(`${start}-1@mail.example>`), inboundMessageKey(`${start}-2@mail.example>`));
});
