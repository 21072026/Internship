// How a cut list says so (src/lib/listLimit.ts).
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_LIMIT_MAX, capRows, readListLimit } from '../../src/lib/listLimit.ts';

const ask = (qs) => readListLimit(new Request(`https://app.example/api/list${qs}`), 100);

test('a limit is never below the list\'s own size nor above the ceiling', () => {
  assert.equal(ask(''), 100);
  assert.equal(ask('?limit=200'), 200);
  assert.equal(ask('?limit=3'), 100);
  assert.equal(ask('?limit=-1'), 100);
  assert.equal(ask('?limit=abc'), 100);
  assert.equal(ask('?limit=1.5'), 100);
  assert.equal(ask('?limit=999999'), LIST_LIMIT_MAX);
});

test('the extra row says there are more and is not returned', () => {
  assert.deepEqual(capRows([1, 2, 3], 2), { rows: [1, 2], hasMore: true });
  assert.deepEqual(capRows([1, 2], 2), { rows: [1, 2], hasMore: false });
  assert.deepEqual(capRows([], 2), { rows: [], hasMore: false });
});
