// The customer's display name (src/lib/affiliateCustomerNameRule.ts, #4079). SYNTHETIC values.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerNameFrom, customerLabel, CUSTOMER_NAME_MAX } from '../../src/lib/affiliateCustomerNameRule.ts';

test('the company name only, trimmed and capped; never a person', () => {
  assert.equal(customerNameFrom({ company_name: '  Acme   Shop  GmbH ', first_name: 'Ada', last_name: 'Example' }), 'Acme Shop GmbH');
  assert.equal(customerNameFrom({ company_name: null, first_name: 'Ada', last_name: 'Example' }), null);
  assert.equal(customerNameFrom({ company_name: '   ' }), null);
  assert.equal(customerNameFrom(null), null);
  assert.equal(customerNameFrom({ company_name: 'x'.repeat(300) }).length, CUSTOMER_NAME_MAX);
});

test('the admin label wins, then the source name, else nothing', () => {
  assert.equal(customerLabel({ partnerLabel: 'Acme (Berlin)', sourceName: 'Acme GmbH' }), 'Acme (Berlin)');
  assert.equal(customerLabel({ partnerLabel: null, sourceName: 'Acme GmbH' }), 'Acme GmbH');
  assert.equal(customerLabel({ partnerLabel: null, sourceName: null }), null);
});
