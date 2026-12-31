// The rows a record page can step through (src/lib/listWalk.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWalk, placeInWalk } from '../../src/lib/listWalk.ts';

const LIST = '/admin/companies';
const stored = (href, ids) => JSON.stringify({ href, ids });

test('a stored list is read back with its address', () => {
  assert.deepEqual(parseWalk(LIST, stored(`${LIST}?search=a`, ['a1', 'b2'])), { href: `${LIST}?search=a`, ids: ['a1', 'b2'] });
});

test('an address of another page, or something unreadable, is no list', () => {
  for (const text of [null, 'x', '1', stored('/admin/users', ['a']), stored('https://evil.example', ['a']), stored(`${LIST}-x`, ['a']), stored(LIST, ['../x']), stored(LIST, [1])]) {
    assert.equal(parseWalk(LIST, text), null, String(text));
  }
});

test('the ends of the list have no arrow, and a record outside it no place', () => {
  const walk = { href: LIST, ids: ['a', 'b', 'c'] };
  assert.deepEqual(placeInWalk(walk, 'a'), { n: 1, total: 3, prev: null, next: 'b' });
  assert.deepEqual(placeInWalk(walk, 'b'), { n: 2, total: 3, prev: 'a', next: 'c' });
  assert.deepEqual(placeInWalk(walk, 'c'), { n: 3, total: 3, prev: 'b', next: null });
  assert.equal(placeInWalk(walk, 'z'), null);
  assert.equal(placeInWalk(null, 'a'), null);
});
