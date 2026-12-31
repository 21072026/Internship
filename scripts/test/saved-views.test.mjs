// Unit tests for who may keep a view on which list (src/lib/savedViews.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OWN_LIST_SURFACES, SAVED_VIEW_SURFACES, isOwnListSurface, isViewOpen, mayUseSurface } from '../../src/lib/savedViews.ts';

test('a mentor may use the lists of their own records and no other', () => {
  for (const surface of SAVED_VIEW_SURFACES) {
    assert.equal(mayUseSurface(true, surface), true);
    assert.equal(mayUseSurface(false, surface), isOwnListSurface(surface), surface);
  }
  assert.deepEqual([...OWN_LIST_SURFACES], ['mentees', 'leads']);
  assert.equal(isOwnListSurface(null), false);
});

test('a view is open when the list stands on its filters, a missing key reading as empty', () => {
  assert.equal(isViewOpen({ search: 'a' }, { search: 'a', city: '' }), true);
  assert.equal(isViewOpen({ search: 'a', city: '' }, { search: 'a' }), true);
  assert.equal(isViewOpen({ search: 'a' }, { search: 'a', city: 'Bonn' }), false);
  assert.equal(isViewOpen({ search: 'a', city: 'Bonn' }, { search: 'a' }), false);
});
