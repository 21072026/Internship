// The glossary of docs/i18n.md, for the words that kept drifting.
//
// Why it matters beyond taste: a tenant's own terminology (src/lib/terminology.ts)
// replaces exact word forms. "mentör" is not a form of "mentor", so every string
// spelled that way kept the default word for a tenant that had renamed the role.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMessages, readDictionary } from '../i18n-dict-lib.mjs';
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
    const { entries } = readDictionary(loadMessages()).get(locale);
    const strings = [...entries].map(([k, e]) => [k, typeof e === 'string' ? e : e.value])
      // Never shown: the words people type, the glossary's rejected ones first of all.
      .filter(([k]) => !k.startsWith('navWords.'));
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

// docs/i18n.md § Register: the public buyer pages speak formally (siz / Sie) in every sentence.
// The internship landing is left out: its first reader is a mentee, and it says sen / du.
const BUYER_PAGES = ['featureCatalog', 'pricing', 'forCompanies', 'productTourMarketing', 'trust', 'roiCalculator', 'demo', 'imprint', 'privacy', 'terms', 'accessibility', 'publicContact'];
const INFORMAL = {
  tr: /(?<!\p{L})(sen|sana|seni|senin|sende|senden|kendin|(?!dursun)\p{L}*[ıiuüae]rs[ıiuü]n|\p{L}+yorsun|\p{L}+[dt][ıiuü]ğ[ıiuü]n|m[ıi]s[ıi]n)(?!\p{L})/iu,
  de: /(?<!\p{L})(du|dir|dich|dein\p{L}*|euch|eure\p{L}*)(?!\p{L})/iu,
};
const informal = (locale, entries, pages) =>
  entries.filter(([path, value]) => pages.includes(path.split('.')[0]) && INFORMAL[locale].test(value)).map(([path, value]) => `${path}: ${value.slice(0, 120)}`);

for (const locale of Object.keys(INFORMAL)) {
  test(`${locale}: the public buyer pages use the formal address`, () => {
    const { entries } = readDictionary(loadMessages()).get(locale);
    const strings = [...entries].map(([k, e]) => [k, typeof e === 'string' ? e : e.value]);
    for (const page of BUYER_PAGES) assert.ok(strings.some(([k]) => k.startsWith(`${page}.`)), `no ${page} in the dictionary`);
    assert.deepEqual(informal(locale, strings, BUYER_PAGES), []);
    const overlay = leaves(overlayEntries().find((e) => e.vertical === 'MARKETING' && e.locale === locale).overlay);
    assert.deepEqual(informal(locale, overlay, [...BUYER_PAGES, 'landing']), []);
  });
}
