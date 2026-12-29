// The in-app help (#4287): every section and question is worded in all three
// locales, every linked screen still exists, and each role gets the guide of its
// own product only.
// Run: node --test --experimental-strip-types scripts/test/help-guides.test.mjs (part of test:unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { HELP_COMMON_SECTIONS, HELP_GUIDES, guidesFor } from '../../src/lib/helpGuides.ts';
import { AFFILIATE_ADMIN_GUIDE_SECTIONS } from '../../src/lib/affiliateGuide.ts';
import { AFFILIATE_PARTNER_GUIDE_SECTIONS } from '../../src/lib/affiliatePartnerGuide.ts';
import { verticalCapabilities } from '../../src/lib/verticals.ts';
import { dictionaries } from '../../src/i18n/dictionaries.ts';

const LOCALES = ['en', 'tr', 'de'];
const INTERNSHIP = verticalCapabilities('INTERNSHIP');
const MARKETING = verticalCapabilities('MARKETING');

/** Where a guide's words live — keep in step with guideCopy() in src/app/help/page.tsx. */
const copyOf = (t, id) => t.helpCenter.guides[id];

function assertSection(copy, where) {
  assert.ok(copy?.title?.trim(), `${where}: no title`);
  const lines = [...(copy.body ?? []), ...(copy.steps ?? [])];
  assert.ok(lines.length > 0 && lines.every((l) => l.trim()), `${where}: no text`);
}

test('every section and question of every guide is worded in every locale, and nothing is left over', () => {
  for (const locale of LOCALES) {
    const t = dictionaries[locale];
    for (const { id } of HELP_COMMON_SECTIONS) assertSection(t.helpCenter.common[id], `${locale}: common.${id}`);
    for (const [guide, def] of Object.entries(HELP_GUIDES)) {
      const copy = copyOf(t, guide);
      assert.ok(copy?.tab?.trim() && copy?.intro?.trim(), `${locale}: ${guide} has no tab or intro`);
      for (const { id } of def.sections) assertSection(copy.sections[id], `${locale}: ${guide}.${id}`);
      for (const id of def.faq) {
        const item = copy.faq.items[id];
        assert.ok(item?.q?.trim() && item?.a?.trim(), `${locale}: ${guide}.faq.${id} is missing`);
      }
      assert.deepEqual(Object.keys(copy.sections).sort(), def.sections.map((s) => s.id).sort(), `${locale}: ${guide} sections`);
      assert.deepEqual(Object.keys(copy.faq.items).sort(), [...def.faq].sort(), `${locale}: ${guide} questions`);
    }
  }
});

// A guide that quotes a button or heading must quote it as the screen shows it today.
// Words quoted without being a label: the idea of a "last contact".
const NOT_A_LABEL = new Set(['last contact', 'son temas']);

test('every label the help quotes is on a screen in the same language', () => {
  const plain = (s) => s.trim().replace(/’/g, "'").replace(/[.,…:?]+$/, '');
  const strings = (value) =>
    typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
  for (const locale of LOCALES) {
    const { helpCenter, ...screens } = dictionaries[locale];
    const labels = new Set(strings(screens).map(plain));
    const missing = strings(helpCenter)
      .flatMap((text) => [...text.matchAll(/[“„]([^”“„]+)[”“]/g)].map((m) => m[1]))
      .filter((quoted) => !NOT_A_LABEL.has(quoted) && !labels.has(plain(quoted)));
    assert.deepEqual(missing, [], `${locale}: the help quotes labels no screen has`);
  }
});

test('every screen a guide links to exists', () => {
  const all = [
    ...HELP_COMMON_SECTIONS,
    ...Object.values(HELP_GUIDES).flatMap((g) => g.sections),
    ...AFFILIATE_ADMIN_GUIDE_SECTIONS,
    ...AFFILIATE_PARTNER_GUIDE_SECTIONS,
  ];
  for (const { id, screen } of all) {
    if (!screen) continue;
    assert.ok(existsSync(`src/app${screen.split('?')[0]}/page.tsx`), `${id}: ${screen} has no page any more — update the guide`);
  }
});

test('anchors are unique on the page a guide renders', () => {
  for (const [guide, def] of Object.entries(HELP_GUIDES)) {
    const ids = [...def.sections, ...HELP_COMMON_SECTIONS].map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `${guide}: ${ids.join(', ')}`);
    assert.ok(!ids.includes('faq') && !ids.includes('top'), `${guide}: "faq" and "top" are the page's own anchors`);
  }
});

test('each role reads the guide of its own product', () => {
  assert.equal(guidesFor('MENTOR', MARKETING)[0], 'sales');
  // A lead or a customer of the sales product has no working surface: the common part only.
  assert.deepEqual(guidesFor('MENTEE', MARKETING), []);
  assert.deepEqual(guidesFor('COMPANY', MARKETING), []);
  for (const role of ['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE']) {
    assert.ok(!guidesFor(role, INTERNSHIP).includes('sales'), `${role} in INTERNSHIP`);
  }
});
