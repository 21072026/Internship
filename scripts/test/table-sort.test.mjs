// The order of a table sorted by its column headers (src/lib/tableSort.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextSort, sortRows, startsDescending } from '../../src/lib/tableSort.ts';

const by = (v) => (r) => r[v];
const names = (rows) => rows.map((r) => r.n).join('');

test('numbers and text sort both ways, an empty value stays last', () => {
  const rows = [{ n: 'a', v: 2 }, { n: 'b', v: null }, { n: 'c', v: 10 }, { n: 'd', v: 0 }];
  assert.equal(names(sortRows(rows, by('v'), false)), 'dacb');
  assert.equal(names(sortRows(rows, by('v'), true)), 'cadb');
  assert.equal(names(rows), 'abcd', 'the rows themselves are left alone');
});

test('text follows the reader\'s language', () => {
  const rows = ['Zeynep', 'çınar', 'Can', 'Öykü', 'Oya'].map((n) => ({ n }));
  assert.deepEqual(sortRows(rows, by('n'), false, 'tr').map((r) => r.n), ['Can', 'çınar', 'Oya', 'Öykü', 'Zeynep']);
});

test('equal rows keep their places, and no column means the given order', () => {
  const rows = [{ n: 'a', v: 1 }, { n: 'b', v: 1 }, { n: 'c', v: 1 }];
  assert.equal(names(sortRows(rows, by('v'), true)), 'abc');
  assert.equal(names(sortRows(rows, undefined, true)), 'abc');
});

test('three clicks lead back to the given order', () => {
  assert.equal(nextSort('', 'v', true), '-v');
  assert.equal(nextSort('-v', 'v', true), 'v');
  assert.equal(nextSort('v', 'v', true), '');
  assert.equal(nextSort('v', 'n', false), 'n');
});

test('a column of numbers starts from the largest, a column of names from A', () => {
  assert.equal(startsDescending([{ v: null }, { v: 0 }], by('v')), true);
  assert.equal(startsDescending([{ v: 'x' }], by('v')), false);
  assert.equal(startsDescending([], by('v')), false);
});
