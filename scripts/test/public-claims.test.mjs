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

test('no card of the marketing catalogue sells a module that product does not have', async () => {
  const { getFeatures, isFeatureShown } = await import('../../src/lib/features.ts');
  const { applyVerticalOverlay } = await import('../../src/i18n/verticalOverlays.ts');
  const { verticalCapabilities } = await import('../../src/lib/verticals.ts');
  const foreign = {
    en: /\b(internships?|interviews?|cohorts?|placements?|weekly.reports?|certificates?|career|hiring|candidates?|projects?)\b/i,
    tr: /(staj|mülakat|kohort|yerleştirme|haftalık rapor|sertifika|kariyer|işe alım|proje)/i,
    de: /(praktik|vorstellungsgespräch|kohorte|vermittlung|wochenbericht|zertifikat|karriere|recruiting|kandidat|projekt)/i,
  };
  const found = [];
  for (const [locale, words] of Object.entries(foreign)) {
    const t = applyVerticalOverlay(getDictionary(locale), locale, 'MARKETING', { product: 'coreCRM' });
    const shown = getFeatures(t).filter((f) => isFeatureShown(f, verticalCapabilities('MARKETING')));
    assert.ok(shown.length > 20);
    for (const f of shown) {
      // Its "certificate" is the SSO one.
      if (f.key === 'integrationHealth') continue;
      const hit = words.exec(`${f.title} ${f.desc}`);
      if (hit) found.push(`${locale} ${f.key}: ${hit[0]}`);
    }
  }
  assert.deepEqual(found, []);
});
