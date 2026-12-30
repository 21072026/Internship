// Unit tests for an account with several leads (#4273).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountEventRecord, samePerson } from '../../src/lib/secondLeadRule.ts';

const rec = (id, status = 'ACTIVE', trial = false, contactId = `contact-${id}`) => ({ id, status, contactId, trialStartedAt: trial ? new Date(0) : null, trialEndsAt: null });
const pick = (records, won = []) => accountEventRecord(records, new Set(won));

test('one open record, or none, is picked as before several leads existed', () => {
  assert.equal(pick([]), null);
  assert.equal(pick([rec('closed-new', 'COMPLETED'), rec('open')]).id, 'open');
  assert.equal(pick([rec('newest', 'COMPLETED'), rec('older', 'COMPLETED')]).id, 'newest');
});

test('two open records of the primary contact keep the older rule: the newest', () => {
  assert.equal(pick([rec('newest', 'ACTIVE', false, null), rec('trial', 'ACTIVE', true, null)]).id, 'newest');
});

test('of several open records only the single trial or customer is moved', () => {
  assert.equal(pick([rec('new'), rec('trial', 'ACTIVE', true)]).id, 'trial');
  assert.equal(pick([rec('new'), rec('won')], ['won']).id, 'won');
  assert.equal(pick([rec('a'), rec('b')]), 'unclear');
  assert.equal(pick([rec('a', 'ACTIVE', true), rec('b')], ['b']), 'unclear');
});

test('a person is recognised by address first, by phone only when an address is missing', () => {
  assert.equal(samePerson('A@x.example', '1', 'a@x.example', '2'), true);
  assert.equal(samePerson('a@x.example', '1', 'b@x.example', '1'), false);
  assert.equal(samePerson(null, '1', 'b@x.example', '1'), true);
  assert.equal(samePerson(null, '', null, ''), false);
});
