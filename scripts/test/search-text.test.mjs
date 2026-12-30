// Unit tests for the search rule (src/lib/searchText.ts, docs/search.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldSearchText, likeLiteral, matchesSearch, searchRank, searchSpellings, searchWhere, searchWords } from '../../src/lib/searchText.ts';

test('names are found however they are typed', () => {
  for (const [typed, stored] of [
    ['yilmaz', 'Ayşe Yılmaz'], ['YILMAZ', 'Ayşe Yılmaz'], ['ipek', 'İpek Şen'], ['İPEK', 'Ipek Sen'],
    ['isik', 'Şevval Işık'], ['muller', 'Lukas Müller'], ['mueller', 'Lukas Müller'], ['müller', 'Lukas Mueller'],
    ['gross', 'Jan Groß'], ['groß', 'Jan Gross'], ['samuel', 'Samuel Koç'], ['uel', 'Samuel Koç'], ['bjorn', 'Bjørn Dahl'],
  ]) assert.ok(matchesSearch(typed, [stored]), `${typed} → ${stored}`);
  assert.ok(!matchesSearch('ali', ['Alan Kaya']));
});

test('every word must match, in any order and any field', () => {
  assert.ok(matchesSearch('yılmaz ayşe', ['Ayşe Yılmaz']));
  assert.ok(matchesSearch('ayse acme', ['Ayşe Yılmaz', null, 'Acme Sales']));
  assert.ok(!matchesSearch('ayse other', ['Ayşe Yılmaz', 'Acme Sales']));
  assert.ok(matchesSearch('   ', []));
});

test('the database is asked for the spellings its collation tells apart', () => {
  const has = (typed, spelling) => assert.ok(searchSpellings(typed).includes(spelling), `${typed} → ${searchSpellings(typed)}`);
  has('yilmaz', 'yılmaz');
  has('YILMAZ', 'YiLMAZ');
  has('isik', 'ısık');
  has('firinci', 'fırıncı');
  has('gross', 'groß');
  has('groß', 'gross');
  has('mueller', 'muller');
  has('müller', 'mueller');
  assert.deepEqual(searchSpellings('acme'), ['acme']);
  assert.equal(searchSpellings('yilmaz')[0], 'yilmaz');
  assert.ok(searchSpellings('grüssißue').length <= 8);
});

test('searchWhere asks for each word and escapes wildcards', () => {
  assert.deepEqual(searchWhere('  ', () => [{}]), {});
  assert.deepEqual(searchWhere('acme 5%', (text) => [{ name: text }, { city: text }]), {
    AND: [
      { OR: [{ name: { contains: 'acme' } }, { city: { contains: 'acme' } }] },
      { OR: [{ name: { contains: '5\\%' } }, { city: { contains: '5\\%' } }] },
    ],
  });
  assert.equal(likeLiteral('a_b\\'), 'a\\_b\\\\');
  assert.equal(searchWords('a b c d e f g h').length, 6);
});

test('the best title comes first', () => {
  const names = ['Hassan Ali', 'Alina Berg', 'Ali', 'Natalia Roth', 'Ali Kaya'];
  const sorted = [...names].sort((a, b) => searchRank('ali', a) - searchRank('ali', b));
  assert.deepEqual(sorted, ['Ali', 'Alina Berg', 'Ali Kaya', 'Hassan Ali', 'Natalia Roth']);
  assert.equal(searchRank('kaya ali', 'Ali Kaya'), 2);
  assert.equal(searchRank('someone@example.com', 'Ali Kaya'), 4);
  assert.equal(foldSearchText(' Łukasz '), 'lukasz');
});
