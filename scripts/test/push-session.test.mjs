import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureCeiling, pushSessionStep, MAX_REFUSALS, MAX_UNREACHABLE } from '../../src/lib/pushSessionRule.ts';

// Whose pushes a browser may receive (#4487), and when a failing one is dropped.

const facts = (over = {}) => ({ signedIn: true, userId: 'ada', impersonating: false, wanted: true, owner: 'ada', pending: false, ...over });

test('a sign-in of the same person restores the subscription, a plain page load does not', () => {
  assert.equal(pushSessionStep(facts({ pending: true })), 'restore');
  assert.equal(pushSessionStep(facts()), 'none');
});

test('somebody else signing in on the same browser gets nothing', () => {
  assert.equal(pushSessionStep(facts({ userId: 'bob', pending: true })), 'none');
});

test('impersonation never touches the subscription', () => {
  assert.equal(pushSessionStep(facts({ impersonating: true, pending: true })), 'none');
  assert.equal(pushSessionStep(facts({ impersonating: true, owner: null })), 'none');
});

test('a session that ended without the sign-out button still counts as one', () => {
  assert.equal(pushSessionStep(facts({ signedIn: false, userId: null })), 'hold');
  assert.equal(pushSessionStep(facts({ signedIn: false, userId: null, pending: true })), 'none');
  assert.equal(pushSessionStep(facts({ signedIn: false, userId: null, owner: null })), 'none');
});

test('a subscription from before the owner was recorded is looked up', () => {
  assert.equal(pushSessionStep(facts({ owner: null })), 'adopt');
});

test('the switch being off wins over everything', () => {
  for (const over of [{ pending: true }, { owner: null }, { signedIn: false }]) assert.equal(pushSessionStep(facts({ wanted: false, ...over })), 'none');
});

test('a refusal drops a subscription soon, an outage only after a long run', () => {
  for (const status of [400, 401, 403, 413]) assert.equal(failureCeiling(status), MAX_REFUSALS);
  for (const status of [undefined, 408, 429, 500, 503]) assert.equal(failureCeiling(status), MAX_UNREACHABLE);
});
