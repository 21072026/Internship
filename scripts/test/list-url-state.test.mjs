// Unit tests for a list's state in its address (src/lib/listUrlState.ts, docs/lists.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeListState, knownValue, listStateQuery, pageNumber, readListState, isDay } from '../../src/lib/listUrlState.ts';

const D = { search: '', status: 'ALL', page: '1' };

test('an address round-trips, and defaults stay out of it', () => {
  const state = { search: 'Müller & Co', status: 'ACTIVE', page: '3' };
  assert.deepEqual(readListState(D, new URLSearchParams(listStateQuery(D, state))), state);
  assert.equal(listStateQuery(D, D), '');
  assert.deepEqual(readListState(D, new URLSearchParams('')), D);
  assert.equal(readListState(D, new URLSearchParams({ search: 'x'.repeat(500) })).search.length, 200);
});

test('parameters of the page itself survive, and a cleared filter leaves', () => {
  assert.equal(listStateQuery(D, { ...D, search: 'a' }, '?new=lead&status=ACTIVE'), 'new=lead&search=a');
});

test('a changed filter starts at page 1; a changed page keeps the filter', () => {
  const at3 = { search: 'a', status: 'ALL', page: '3' };
  assert.equal(changeListState(D, at3, { search: 'ab' }).page, '1');
  assert.deepEqual(changeListState(D, at3, { page: '4' }), { ...at3, page: '4' });
  assert.deepEqual(changeListState({ q: '' }, { q: 'a' }, { q: 'b' }), { q: 'b' });
});

test('values from an address are checked', () => {
  assert.equal(knownValue('ACTIVE', ['ALL', 'ACTIVE'], 'ALL'), 'ACTIVE');
  assert.equal(knownValue('nonsense', ['ALL', 'ACTIVE'], 'ALL'), 'ALL');
  for (const [raw, n] of [['2', 2], ['0', 1], ['-4', 1], ['x', 1], ['9'.repeat(30), 100_000]]) assert.equal(pageNumber(raw), n);
});

test('a day from an address is a real calendar day', () => {
  for (const good of ['2026-01-31', '2028-02-29']) assert.equal(isDay(good), true, good);
  for (const bad of ['', '2026-02-31', '2026-2-3', 'x', '2026-13-01', '2026-01-01T00:00']) assert.equal(isDay(bad), false, bad);
});
