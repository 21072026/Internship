// Unit tests for "who is this lead about" (#4273).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadAddress, leadContactOf } from '../../src/lib/leadContact.ts';

const company = { contactName: 'Ada', contactEmail: 'ada@shop.example', contactPhone: '1', contactPosition: 'CEO' };
const lead = { fullName: 'Lead Row', phone: '9' };

test('an unbound lead shows the primary contact, else its own row', () => {
  assert.deepEqual(leadContactOf(null, company, lead), { name: 'Ada', email: 'ada@shop.example', phone: '1', position: 'CEO' });
  assert.deepEqual(leadContactOf(null, null, lead), { name: 'Lead Row', email: null, phone: '9', position: null });
});

test('a bound lead never borrows a field from the primary contact', () => {
  const bob = { name: 'Bob', email: null, phone: null, position: null };
  assert.deepEqual(leadContactOf(bob, company, lead), bob);
  assert.equal(leadAddress({ company, menteeRelations: [{ contact: { email: null } }] }), null);
  assert.equal(leadAddress({ company, menteeRelations: [{ contact: { email: 'bob@shop.example' } }] }), 'bob@shop.example');
  assert.equal(leadAddress({ company, menteeRelations: [{ contact: null }] }), 'ada@shop.example');
});
