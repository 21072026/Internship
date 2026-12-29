// Unit tests for the orders of a people list (src/lib/listSort.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_SORTS, parseListSort, relationOrderBy, userOrderBy } from '../../src/lib/listSort.ts';

test('an unknown order is the default of the list', () => {
  assert.equal(parseListSort('name'), 'name');
  assert.equal(parseListSort('bogus'), 'newest');
  assert.equal(parseListSort(null, 'oldest'), 'oldest');
});

test('every order ends in the id, so no page repeats or drops a row', () => {
  for (const sort of LIST_SORTS) {
    for (const order of [userOrderBy(sort), relationOrderBy(sort)]) assert.deepEqual(order.at(-1), { id: 'asc' });
  }
  assert.deepEqual(userOrderBy('newest')[0], { createdAt: 'desc' });
  assert.deepEqual(userOrderBy('name')[0], { fullName: 'asc' });
  assert.deepEqual(relationOrderBy('oldest')[0], { startDate: 'asc' });
  assert.deepEqual(relationOrderBy('name')[0], { mentee: { fullName: 'asc' } });
});
