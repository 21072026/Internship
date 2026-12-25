// The affiliate FAQ search (#4243, src/lib/affiliateFaq.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterFaq, faqAnchor, AFFILIATE_ADMIN_FAQ, AFFILIATE_PARTNER_FAQ } from '../../src/lib/affiliateFaq.ts';

const items = [
  { id: 'a', q: 'Ödememi ne zaman alırım?', a: 'Onaylanan komisyonlar havaleyle ödenir.' },
  { id: 'b', q: 'Wie ändere ich meine Bankverbindung?', a: 'Unter Bankverbindung. Größe egal.' },
  { id: 'c', q: 'How do I share my link?', a: 'Copy it on the home page.' },
];

test('an empty query returns every question in order', () => {
  assert.deepEqual(filterFaq(items, '').map((i) => i.id), ['a', 'b', 'c']);
  assert.deepEqual(filterFaq(items, '   ').map((i) => i.id), ['a', 'b', 'c']);
});

test('matching ignores case, accents and Turkish/German letters', () => {
  assert.deepEqual(filterFaq(items, 'odeme').map((i) => i.id), ['a']);
  assert.deepEqual(filterFaq(items, 'ALIRIM').map((i) => i.id), ['a']);
  assert.deepEqual(filterFaq(items, 'andere').map((i) => i.id), ['b']);
  assert.deepEqual(filterFaq(items, 'grosse').map((i) => i.id), ['b']);
});

test('every word must match, in question or answer, any order', () => {
  assert.deepEqual(filterFaq(items, 'home link').map((i) => i.id), ['c']);
  assert.deepEqual(filterFaq(items, 'link banana').map((i) => i.id), []);
  assert.deepEqual(filterFaq(items, 'havaleyle').map((i) => i.id), ['a']);
});

test('question ids are unique and give stable anchors', () => {
  for (const list of [AFFILIATE_ADMIN_FAQ, AFFILIATE_PARTNER_FAQ]) assert.equal(new Set(list).size, list.length);
  assert.equal(faqAnchor('whenPaid'), 'faq-whenPaid');
});
