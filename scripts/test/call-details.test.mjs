import test from 'node:test';
import assert from 'node:assert/strict';
import { callDetailsAllowed, callTotals, clearedCallDetails } from '../../src/lib/callDetails.ts';

test('only a call carries a direction or a length', () => {
  assert.equal(callDetailsAllowed('Call', 'REACHED', { callDirection: 'IN', callMinutes: 5 }), true);
  assert.equal(callDetailsAllowed('Email', undefined, { callDirection: 'IN' }), false);
  assert.equal(callDetailsAllowed('WhatsApp', 'REACHED', { callMinutes: 5 }), false);
  assert.equal(callDetailsAllowed('Meeting', undefined, { callDirection: null, callMinutes: null }), true);
});

test('a call nobody answered has a direction but no length', () => {
  assert.equal(callDetailsAllowed('Call', 'NOT_REACHED', { callDirection: 'OUT' }), true);
  assert.equal(callDetailsAllowed('Call', 'NOT_REACHED', { callMinutes: 1 }), false);
});

test('an edit drops what the row can no longer carry', () => {
  assert.deepEqual(clearedCallDetails('Email', 'REACHED'), { callDirection: null, callMinutes: null });
  assert.deepEqual(clearedCallDetails('Call', 'NOT_REACHED'), { callMinutes: null });
  assert.deepEqual(clearedCallDetails('Call', 'REACHED'), {});
});

test('totals: an unknown direction or length is left out, not counted as zero', () => {
  assert.deepEqual(
    callTotals([
      { outcome: 'REACHED', callDirection: 'OUT', count: 3, timed: 2, minutes: 25 },
      { outcome: 'REACHED', callDirection: null, count: 4, timed: 0, minutes: null },
      { outcome: 'NOT_REACHED', callDirection: 'OUT', count: 2, timed: 0, minutes: null },
      { outcome: 'REACHED', callDirection: 'IN', count: 1, timed: 1, minutes: 7 },
    ]),
    { calls: 10, reached: 8, incoming: 1, outgoing: 5, minutes: 32, timed: 3 },
  );
});
