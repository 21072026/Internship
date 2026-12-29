// The glossary of docs/i18n.md, for the words that kept drifting.
//
// Why it matters beyond taste: a tenant's own terminology (src/lib/terminology.ts)
// replaces exact word forms. "mentör" is not a form of "mentor", so every string
// spelled that way kept the default word for a tenant that had renamed the role.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DICT_PATH, readDictionary } from '../i18n-dict-lib.mjs';
import { overlayEntries } from '../../src/i18n/verticalOverlays.ts';

// `except` removes the phrases where the word is right before the search runs.
const BANNED = {
  tr: [
    { word: /ment[öÖ]r/i, use: 'mentor' },
    { word: /organizasyon/i, use: 'kurum' },
    { word: /kuruluş/i, use: 'kurum', except: /kâr amacı gütmeyen (bir )?kuruluş\p{L}*/giu },
    // "şifreli" / "şifrelenir" is encryption, not a password.
    { word: /[şŞ]ifre(?!l[ie])/, use: 'parola' },
  ],
  de: [
    { word: /\bTarif/, use: 'Plan' },
    { word: /Pipeline-Stufe|\bStufen(wechsel|frist)/, use: 'Phase' },
    { word: /\p{L}\*in(nen)?\b/u, use: 'the colon form (Nutzer:in)' },
  ],
};

function hits(locale, entries) {
  const out = [];
  for (const [path, value] of entries) {
    for (const { word, use, except } of BANNED[locale]) {
      if (word.test(except ? value.replace(except, '') : value)) out.push(`${path}: use "${use}" in: ${value.slice(0, 120)}`);
    }
  }
  return out;
}

const leaves = (node, path = []) =>
  typeof node === 'string'
    ? [[path.join('.'), node]]
    : Object.entries(node ?? {}).flatMap(([k, v]) => leaves(v, [...path, k]));

for (const locale of Object.keys(BANNED)) {
  test(`${locale}: the dictionary keeps to the glossary`, () => {
    const { entries } = readDictionary(readFileSync(DICT_PATH, 'utf8')).get(locale);
    const strings = [...entries].map(([k, e]) => [k, typeof e === 'string' ? e : e.value]);
    assert.ok(strings.length > 1000 && strings.every(([, v]) => typeof v === 'string'), 'the dictionary was not read');
    assert.deepEqual(hits(locale, strings), []);
  });

  test(`${locale}: the MARKETING overlay keeps to the glossary`, () => {
    const strings = leaves(overlayEntries().find((e) => e.vertical === 'MARKETING' && e.locale === locale).overlay);
    assert.ok(strings.length > 100, 'the overlay was not read');
    assert.deepEqual(hits(locale, strings), []);
  });
}

test('the exceptions hold', () => {
  assert.deepEqual(hits('tr', [['a', 'kâr amacı gütmeyen kuruluşlar için'], ['b', 'Şifreli yedekler'], ['c', 'şifrelenir']]), []);
  assert.equal(hits('tr', [['a', 'Mentörün'], ['b', 'Şifreni yaz'], ['c', 'kuruluşunuz']]).length, 3);
});
