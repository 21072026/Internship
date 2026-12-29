// What the merge screen offers and suggests (#4331).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareField, inheritsLogin, suggestedKeeper } from '../../src/lib/mergeFieldRule.ts';

test('a field is compared by its value, and an empty string is no value', () => {
  assert.equal(compareField(null, ''), null);
  assert.equal(compareField('x', null), 'only_a');
  assert.equal(compareField('', 'x'), 'only_b');
  assert.equal(compareField(' Köln ', 'Köln'), 'same');
  assert.equal(compareField(new Date(5), new Date(5)), 'same');
  assert.equal(compareField(2024, 2025), 'differs');
});

const record = (id, over = {}) => ({ id, hasLogin: false, isActive: true, hasActiveRelation: false, lastLoginAt: null, createdAt: new Date('2026-01-01'), ...over });

test('the record somebody signs in to is suggested, even when it is newer and has no deal', () => {
  const typedIn = record('typed', { hasActiveRelation: true });
  const own = record('own', { hasLogin: true, createdAt: new Date('2026-06-01') });
  assert.equal(suggestedKeeper(typedIn, own), 'own');
  assert.equal(suggestedKeeper(own, typedIn), 'own');
});

test('then the active one, the one worked with, the one used last, the older one', () => {
  assert.equal(suggestedKeeper(record('a', { isActive: false }), record('b')), 'b');
  assert.equal(suggestedKeeper(record('a'), record('b', { hasActiveRelation: true })), 'b');
  assert.equal(suggestedKeeper(record('a', { lastLoginAt: new Date(1) }), record('b', { lastLoginAt: new Date(2) })), 'b');
  assert.equal(suggestedKeeper(record('a', { createdAt: new Date('2026-05-01') }), record('b')), 'b');
  assert.equal(suggestedKeeper(record('a'), record('b')), 'a');
});

test('a login moves only onto a record that has none', () => {
  const stub = { email: 'mentee.x.1f@import.local', password: '!created-no-login' };
  const real = { email: 'aylin@example.com', password: '$2a$10$hash' };
  assert.equal(inheritsLogin(stub, real), true);
  assert.equal(inheritsLogin(real, stub), false);
  assert.equal(inheritsLogin(real, { ...real, email: 'other@example.com' }), false);
  assert.equal(inheritsLogin(stub, stub), false);
  // A real address nobody claimed yet can still be claimed by its owner.
  assert.equal(inheritsLogin({ ...stub, email: 'typed@example.com' }, real), false);
  assert.equal(inheritsLogin(stub, { email: 'erased-1@erased.local', password: 'x' }), false);
});
