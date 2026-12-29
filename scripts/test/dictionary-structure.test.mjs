// The texts live in src/i18n/messages/<locale>/<area>.ts and are merged by one
// index.ts per locale. The merge is a spread, so TypeScript stays silent when
// two areas declare the same namespace (the later one would win) and when an
// area file is never imported at all. This test is what notices.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictionaries } from '../../src/i18n/dictionaries.ts';
import { locales } from '../../src/i18n/config.ts';
import { loadMessages, localeIndex, readDictionary } from '../i18n-dict-lib.mjs';

const files = loadMessages();
const areasOf = (locale) =>
  [...files.keys()].filter((f) => f.startsWith(`${locale}/`) && !f.endsWith('/index.ts')).map((f) => f.slice(locale.length + 1, -3));

test('every locale has a folder with the same area files as English', () => {
  assert.deepEqual([...new Set([...files.keys()].map((f) => f.split('/')[0]))].sort(), [...locales].sort());
  for (const locale of locales) assert.deepEqual(areasOf(locale), areasOf('en'), locale);
});

test('every index.ts merges exactly the area files beside it, in alphabetical order', () => {
  for (const locale of locales) {
    // Compared as text: `git diff` of this failure shows the line to add.
    assert.equal(files.get(`${locale}/index.ts`), localeIndex(locale, areasOf(locale)));
  }
});

test('a namespace is in exactly one area, the same one in every locale', async () => {
  for (const locale of locales) {
    const areaOf = new Map();
    for (const area of areasOf(locale)) {
      const { default: messages } = await import(`../../src/i18n/messages/${locale}/${area}.ts`);
      for (const ns of Object.keys(messages)) {
        assert.ok(!areaOf.has(ns), `${locale}: namespace "${ns}" is in ${areaOf.get(ns)}.ts and in ${area}.ts`);
        areaOf.set(ns, area);
      }
    }
    assert.deepEqual([...areaOf.keys()].sort(), Object.keys(dictionaries[locale]).sort());
  }
});

test('the reader of the check scripts sees every string the app sees', () => {
  const count = (v) => (typeof v === 'string' ? 1 : Object.values(v).reduce((n, x) => n + count(x), 0));
  for (const [locale, { entries }] of readDictionary(files)) assert.equal(entries.size, count(dictionaries[locale]), locale);
});
