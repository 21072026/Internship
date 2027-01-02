import test from 'node:test';
import assert from 'node:assert/strict';
import { mayDeleteAccountNote, mayEditAccountNote, mayReadAccountNotes, mayWriteAccountNote, parseAccountNote } from '../../src/lib/accountNoteRule.ts';

const NOW = new Date('2026-12-28T12:00:00Z');
const code = (raw) => parseAccountNote(raw, NOW, 5000).code;

test('a note needs words; kind and time have defaults', () => {
  assert.deepEqual(parseAccountNote({ body: '  Asked for a quote ' }, NOW, 5000), { ok: true, kind: 'NOTE', body: 'Asked for a quote', happenedAt: NOW });
  assert.equal(parseAccountNote({ body: 'x', kind: 'CALL', happenedAt: '2026-12-20T12:00:00Z' }, NOW, 5000).kind, 'CALL');
  assert.equal(code({ body: '   ' }), 'empty');
  assert.equal(code(null), 'empty');
  assert.equal(code({ body: 'x'.repeat(5001) }), 'too_long');
});

test('an unknown kind, a broken date and a future one are refused', () => {
  assert.equal(code({ body: 'x', kind: 'SMS' }), 'invalid_kind');
  assert.equal(code({ body: 'x', happenedAt: 'soon' }), 'invalid_date');
  assert.equal(code({ body: 'x', happenedAt: 5 }), 'invalid_date');
  assert.equal(code({ body: 'x', happenedAt: '0026-12-20T12:00:00Z' }), 'invalid_date');
  assert.equal(code({ body: 'x', happenedAt: '2026-12-29T12:00:00Z' }), 'date_in_future');
  assert.equal(parseAccountNote({ body: 'x', happenedAt: '2026-12-28T12:00:30Z' }, NOW, 5000).ok, true);
});

test('who reads, writes and deletes', () => {
  const nobody = { mine: false, manages: false, readsAll: false };
  const reader = { ...nobody, readsAll: true };
  const owner = { ...nobody, mine: true };
  const manager = { ...nobody, manages: true };
  assert.deepEqual([nobody, reader, owner, manager].map(mayReadAccountNotes), [false, true, true, true]);
  assert.deepEqual([nobody, reader, owner, manager].map(mayWriteAccountNote), [false, false, true, true]);
  const note = { authorId: 'me' };
  assert.equal(mayDeleteAccountNote(owner, note, 'me'), true);
  assert.equal(mayDeleteAccountNote(owner, note, 'you'), false);
  // Somebody the account no longer belongs to changes nothing there any more.
  assert.equal(mayDeleteAccountNote(reader, note, 'me'), false);
  assert.equal(mayDeleteAccountNote(manager, { authorId: null }, 'you'), true);
});

test('only the author corrects a note, and an emptied one stays empty', () => {
  const owner = { mine: true, manages: false, readsAll: false };
  const admin = { mine: false, manages: true, readsAll: true };
  const reader = { mine: false, manages: false, readsAll: true };
  const note = { authorId: 'me', body: 'Call again' };
  assert.equal(mayEditAccountNote(owner, note, 'me'), true);
  assert.equal(mayEditAccountNote(admin, note, 'me'), true);
  assert.equal(mayEditAccountNote(admin, note, 'you'), false);
  assert.equal(mayEditAccountNote(reader, note, 'me'), false);
  assert.equal(mayEditAccountNote(owner, { ...note, body: '' }, 'me'), false);
});
