// Which accounts a reminder or digest no longer goes to (#4498).
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountSwitchedOff, switchedOffRefuses } from '../../src/lib/switchedOffAccount.ts';

const off = { isActive: false, pendingApproval: false, emailVerified: true };

test('switched off is not the same as not let in yet', () => {
  assert.equal(accountSwitchedOff(off), true);
  assert.equal(accountSwitchedOff({ ...off, isActive: true }), false);
  assert.equal(accountSwitchedOff({ ...off, pendingApproval: true }), false);
  assert.equal(accountSwitchedOff({ ...off, emailVerified: false }), false);
});

test('an account nobody read is not treated as switched off', () => {
  assert.equal(accountSwitchedOff(null), false);
  assert.equal(accountSwitchedOff(undefined), false);
  assert.equal(accountSwitchedOff({}), false);
});

test('only bulk mail is refused, and never the re-engagement pool', () => {
  assert.equal(switchedOffRefuses(off, { bulkGroup: true, category: 'stage-deadline' }), true);
  assert.equal(switchedOffRefuses(off, { bulkGroup: true }), true);
  assert.equal(switchedOffRefuses(off, { bulkGroup: false, category: 'stage-update' }), false);
  assert.equal(switchedOffRefuses(off, { bulkGroup: true, category: 're-engagement' }), false);
  assert.equal(switchedOffRefuses({ ...off, isActive: true }, { bulkGroup: true }), false);
});
