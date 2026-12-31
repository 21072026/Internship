import test from 'node:test';
import assert from 'node:assert/strict';
import { changedFields } from '../../src/lib/changedFields.ts';

test('only what differs from the opened record is sent', () => {
  const opened = { title: 'A', openings: 2, filled: 1, skills: ['x', 'y'], city: null };
  assert.deepEqual(changedFields({ title: 'B', openings: 2, filled: 1, skills: ['x', 'y'], city: '' }, opened), { title: 'B' });
  assert.deepEqual(changedFields({ title: 'A', skills: ['y', 'x'] }, opened), { skills: ['y', 'x'] });
});

test('clearing a field and setting a zero or false are changes', () => {
  assert.deepEqual(changedFields({ city: '' }, { city: 'Bonn' }), { city: '' });
  assert.deepEqual(changedFields({ filled: 0, open: false }, { filled: 1 }), { filled: 0, open: false });
});
