import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { recordOfPath, parseRefs, withRecent, RECENT_KEPT } = await import('../../src/lib/recentRecords.ts');

const id = (n) => `cmabcdefgh${String(n).padStart(4, '0')}`;

test('a record page names its record, a list or a form does not', () => {
  assert.deepEqual(recordOfPath(`/admin/candidates/${id(1)}`), { kind: 'person', id: id(1) });
  assert.deepEqual(recordOfPath(`/sales/leads/${id(1)}`), { kind: 'relation', id: id(1) });
  assert.deepEqual(recordOfPath(`/sales/accounts/${id(1)}`), { kind: 'company', id: id(1) });
  for (const path of ['/admin', '/admin/candidates', '/mentor/mentees/new', `/admin/requisitions/${id(1)}/edit`, `/admin/users/${id(1)}`]) {
    assert.equal(recordOfPath(path), null, path);
  }
});

test('the list is newest first, holds a record once and stays short', () => {
  let list = [];
  for (let n = 0; n < RECENT_KEPT + 3; n++) list = withRecent(list, { kind: 'person', id: id(n) });
  assert.equal(list.length, RECENT_KEPT);
  assert.equal(list[0].id, id(RECENT_KEPT + 2));
  list = withRecent(list, { kind: 'person', id: id(5) });
  assert.equal(list[0].id, id(5));
  assert.equal(list.filter((r) => r.id === id(5)).length, 1);
});

test('text that is not a list of records reads as none', () => {
  assert.deepEqual(parseRefs(null), []);
  assert.deepEqual(parseRefs(`user:${id(1)},person:../x,person:,<b>`), []);
  assert.deepEqual(parseRefs(`person:${id(1)},person:${id(1)}`), [{ kind: 'person', id: id(1) }]);
});
