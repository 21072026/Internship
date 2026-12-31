import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { EMAIL_GROUPS } = await import('../../src/lib/emailGroups.ts');
const { getPlan } = await import('../../src/lib/plans.ts');
const { getDictionary } = await import('../../src/i18n/dictionaries.ts');

// Figures the public pages spell out in a sentence, next to the code they count.

test('the catalogue names as many kinds of e-mail as there are switches', () => {
  const switches = EMAIL_GROUPS.filter((g) => !g.essential).length;
  const words = { 13: { en: 'Thirteen', tr: 'On üç', de: 'Dreizehn' } }[switches];
  assert.ok(words, `${switches} switches: write the new number into featureCatalog.items.emailGroups and here`);
  for (const [locale, word] of Object.entries(words)) {
    assert.ok(getDictionary(locale).featureCatalog.items.emailGroups.d.startsWith(`${word} `), locale);
  }
});

test('the pricing FAQ names the cap of the free plan', () => {
  const cap = getPlan('community').limits.activePairs;
  for (const locale of ['en', 'tr', 'de']) assert.match(getDictionary(locale).pricing.faq3A, new RegExp(`Community.*\\b${cap}\\b`), locale);
});
