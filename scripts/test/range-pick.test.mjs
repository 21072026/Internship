// Shift and a click on a list's boxes (src/lib/rangePick.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rangeBetween, withRows } from '../../src/lib/rangePick.ts';

const IDS = ['a', 'b', 'c', 'd', 'e'];

test('the stretch reaches from the last box to this one, in either direction', () => {
  assert.deepEqual(rangeBetween(IDS, 'b', 'd'), ['b', 'c', 'd']);
  assert.deepEqual(rangeBetween(IDS, 'd', 'b'), ['b', 'c', 'd']);
  assert.deepEqual(rangeBetween(IDS, 'c', 'c'), ['c']);
});

test('without a last box on this list only the clicked row is meant', () => {
  assert.deepEqual(rangeBetween(IDS, null, 'c'), ['c']);
  assert.deepEqual(rangeBetween(IDS, 'gone', 'c'), ['c']);
});

test('rows are added once and taken out, the rest of the selection stays', () => {
  assert.deepEqual(withRows(['x', 'b'], ['a', 'b'], true), ['x', 'a', 'b']);
  assert.deepEqual(withRows(['x', 'a', 'b'], ['a', 'b'], false), ['x']);
});
