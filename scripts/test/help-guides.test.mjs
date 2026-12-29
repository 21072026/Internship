// The in-app help (#4287): every section and question is worded in all three
// locales, every linked screen still exists, and each role gets the guide of its
// own product only.
// Run: node --test --experimental-strip-types scripts/test/help-guides.test.mjs (part of test:unit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { HELP_COMMON_SECTIONS, HELP_GUIDES, guidesFor, sectionForPage } from '../../src/lib/helpGuides.ts';
import { AFFILIATE_ADMIN_GUIDE_SECTIONS } from '../../src/lib/affiliateGuide.ts';
import { AFFILIATE_PARTNER_GUIDE_SECTIONS } from '../../src/lib/affiliatePartnerGuide.ts';
import { verticalCapabilities } from '../../src/lib/verticals.ts';
import { dictionaries } from '../../src/i18n/dictionaries.ts';
import { applyVerticalOverlay } from '../../src/i18n/verticalOverlays.ts';

const LOCALES = ['en', 'tr', 'de'];
const INTERNSHIP = verticalCapabilities('INTERNSHIP');
const MARKETING = verticalCapabilities('MARKETING');

/** Where a guide's words live — keep in step with guideCopy() in src/app/help/page.tsx. */
const copyOf = (t, id) => t.helpCenter.guides[id] ?? t[`help${id[0].toUpperCase()}${id.slice(1)}`];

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

test('every screen a guide links to exists', () => {
  const all = [
    ...HELP_COMMON_SECTIONS,
    ...Object.values(HELP_GUIDES).flatMap((g) => g.sections),
    ...AFFILIATE_ADMIN_GUIDE_SECTIONS,
    ...AFFILIATE_PARTNER_GUIDE_SECTIONS,
  ];
  for (const { id, screen, also = [] } of all) {
    for (const page of screen ? [screen, ...also] : also) {
      assert.ok(existsSync(`src/app${page.split('?')[0]}/page.tsx`), `${id}: ${page} has no page any more — update the guide`);
    }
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
  assert.equal(guidesFor('MENTOR', INTERNSHIP)[0], 'mentor');
  assert.equal(guidesFor('ADMIN', INTERNSHIP)[0], 'admin');
  assert.deepEqual(guidesFor('ADMIN', MARKETING), ['salesAdmin', 'sales']);
  assert.deepEqual(guidesFor('MENTOR', MARKETING), ['sales']);
  assert.deepEqual(guidesFor('MENTEE', INTERNSHIP), ['mentee']);
  assert.deepEqual(guidesFor('COMPANY', INTERNSHIP), ['company']);
  assert.deepEqual(guidesFor('SOURCE', INTERNSHIP), ['source']);
  // A lead or a customer of the sales product has no working surface: the common part only.
  assert.deepEqual(guidesFor('MENTEE', MARKETING), []);
  assert.deepEqual(guidesFor('COMPANY', MARKETING), []);
  for (const role of ['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE']) {
    assert.ok(guidesFor(role, MARKETING).every((g) => ['sales', 'salesAdmin'].includes(g)), `${role} in MARKETING`);
    assert.ok(!guidesFor(role, INTERNSHIP).some((g) => ['sales', 'salesAdmin'].includes(g)), `${role} in INTERNSHIP`);
  }
});

test('help opens at the section for the page the reader came from', () => {
  const at = (guide, from) => sectionForPage([...HELP_GUIDES[guide].sections, ...HELP_COMMON_SECTIONS], from);
  assert.equal(at('sales', '/sales/leads/42'), 'lead-list');
  assert.equal(at('sales', '/sales'), 'day');
  assert.equal(at('admin', '/admin/nudges'), 'automation');
  assert.equal(at('salesAdmin', '/admin/outbox?status=DRAFT'), 'outbox');
  assert.equal(at('mentor', '/account/feedback'), 'problem');
  assert.equal(at('mentor', '/account'), 'account');
  // A page without a section says nothing, rather than claiming to be the dashboard.
  assert.equal(at('admin', '/admin/billing'), null);
  assert.equal(at('admin', '/admin/boards'), null);
  for (const from of [null, undefined, '', '//evil.example', 'https://evil.example/admin']) assert.equal(at('admin', from), null);
});

/** Every string under a dictionary block. */
function strings(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (node && typeof node === 'object') for (const v of Object.values(node)) strings(v, out);
  return out;
}

// A label as it is compared: case, the apostrophe's shape, a trailing arrow, full stop or "({n})"
// do not matter; a number in the guide stands for the label's {days}.
const plain = (s) => s.trim().toLowerCase().replaceAll('’', "'").replace(/\d+|\{days\}/g, '#').replace(/\s*(\(\{\w+\}\)|[→:.,])$/, '');

test('every button or page a guide names in quotes is called that on screen', () => {
  const missing = [];
  // The partner programme's two guides live on their own pages, but follow the same rule.
  const affiliate = ['affiliateGuide', 'affiliatePartnerGuide'];
  for (const locale of LOCALES) {
    for (const guide of [...Object.keys(HELP_GUIDES), ...affiliate]) {
      const vertical = ['sales', 'salesAdmin', ...affiliate].includes(guide) ? 'MARKETING' : 'INTERNSHIP';
      const t = applyVerticalOverlay(dictionaries[locale], locale, vertical);
      const ui = Object.entries(t).filter(([ns]) => !/^help[A-Z]/.test(ns) && !affiliate.includes(ns)).map(([, block]) => block);
      const labels = new Set(strings(ui).map(plain));
      for (const text of [...strings(copyOf(t, guide) ?? t[guide]), ...strings(t.helpCenter.common)]) {
        for (const [, quoted] of text.matchAll(/[“„]([^”“]+)[”“]/g)) {
          // "- [ ]" is something to type, not a label.
          if (/^\p{L}/u.test(quoted) && !labels.has(plain(quoted))) missing.push(`${locale} ${guide}: “${quoted}”`);
        }
      }
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'a label was renamed or removed: say it in the guide the way the screen says it');
});
