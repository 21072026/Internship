// The words a menu page is found by (src/lib/navSearch.ts, `navWords`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { findNavLinks } = await import('../../src/lib/navSearch.ts');
const { getDictionary } = await import('../../src/i18n/dictionaries.ts');
const { locales } = await import('../../src/i18n/config.ts');

const items = ['retention', 'billing', 'mailLog', 'integrations', 'audit'].map((key) => ({ key }));
const find = (locale, q) => {
  const t = getDictionary(locale);
  return findNavLinks(items, q, (i) => [t.nav[i.key]], t.navWords).map((i) => i.key);
};

test('a page is found by the other words people use for it', () => {
  assert.deepEqual(find('en', 'gdpr'), ['retention']);
  assert.deepEqual(find('tr', 'KVKK'), ['retention']);
  assert.deepEqual(find('de', 'dsgvo'), ['retention']);
  assert.deepEqual(find('de', 'Rechnung'), ['billing']);
  assert.deepEqual(find('en', 'api key'), ['integrations']);
  assert.deepEqual(find('tr', 'api anahtarı'), ['integrations']);
});

test('a name comes before a word, and a word counts from its start only', () => {
  assert.deepEqual(find('en', 'log'), ['mailLog', 'audit']);
  assert.deepEqual(find('en', 'voice'), []);
  assert.deepEqual(find('en', 'ap'), []);
  assert.equal(find('en', '').length, items.length);
});

test('every word list belongs to a menu page', () => {
  const nav = readFileSync(new URL('../../src/lib/navLinks.ts', import.meta.url), 'utf8');
  for (const locale of locales) {
    for (const key of Object.keys(getDictionary(locale).navWords)) assert.match(nav, new RegExp(`key: '${key}'`), key);
  }
});
