// Unit tests for the grouped admin sidebar (#3752) and its page families (#4138).
//
// Folding pages into one row moves links around, and the failure that hides is a
// page nobody can reach any more: in a family whose row never shows, or in no tab
// strip. These assertions pin that every admin destination stays reachable, as a
// row or as a tab of one, for every vertical and admin tier.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_NAV_LINKS,
  NAV_FAMILIES,
  NAV_GROUPS,
  groupNavLinks,
  isNavGroup,
  navFamilyOf,
  navTabsFor,
  visibleNavLinks,
} from '../../src/lib/navLinks.ts';
import { verticalCapabilities } from '../../src/lib/verticals.ts';
import { ADMIN_TIERS, TIER_PERMISSIONS } from '../../src/lib/authzRule.ts';
import { dictionaries } from '../../src/i18n/dictionaries.ts';

const INTERNSHIP = verticalCapabilities('INTERNSHIP');
const MARKETING = verticalCapabilities('MARKETING');

const AUDIENCES = [];
for (const [vertical, caps] of [['INTERNSHIP', INTERNSHIP], ['MARKETING', MARKETING]]) {
  for (const who of [{}, { operator: true }, { superAdmin: true, operator: true }]) {
    AUDIENCES.push({ label: `${vertical} ${JSON.stringify(who)}`, caps, opts: who });
  }
  for (const tier of ADMIN_TIERS) {
    AUDIENCES.push({ label: `${vertical} ${tier}`, caps, opts: { permissions: TIER_PERMISSIONS[tier] } });
  }
}

const visibleFor = ({ caps, opts }) => visibleNavLinks(ADMIN_NAV_LINKS, caps, opts);

test('every admin link is a daily item or sits in a known group', () => {
  for (const l of ADMIN_NAV_LINKS) {
    if (l.group !== undefined) assert.ok(isNavGroup(l.group), `${l.href}: unknown group ${l.group}`);
  }
});

test('a family names real links, once each, and all of them sit in one group', () => {
  const seen = new Set();
  for (const [family, keys] of Object.entries(NAV_FAMILIES)) {
    const groups = new Set();
    for (const key of keys) {
      const link = ADMIN_NAV_LINKS.find((l) => l.key === key);
      assert.ok(link, `${family}: no admin link with key ${key}`);
      assert.ok(!seen.has(key), `${key} is in two families`);
      seen.add(key);
      groups.add(link.group);
      assert.equal(navFamilyOf(link), family);
    }
    assert.equal(groups.size, 1, `${family}: members in ${[...groups].join(', ')}`);
  }
});

test('every admin destination stays reachable, as a row or as a tab, for every audience', () => {
  for (const audience of AUDIENCES) {
    const visible = visibleFor(audience);
    const { top, sections } = groupNavLinks(visible);
    const rows = [...top, ...sections.flatMap((s) => s.rows)];
    const hrefs = rows.flatMap((r) => r.members.map((l) => l.href));
    assert.deepEqual([...hrefs].sort(), visible.map((l) => l.href).sort(), audience.label);
    for (const s of sections) assert.ok(s.rows.length > 0, `${audience.label}: empty group ${s.group}`);
    for (const r of rows) {
      assert.equal(r.link, r.members[0]);
      // A row that hides pages behind it must show them as tabs on each one.
      assert.equal(Boolean(r.family), r.members.length > 1, `${audience.label}: ${r.link.href}`);
      for (const m of r.members) {
        assert.deepEqual(navTabsFor(visible, m.href)?.members, r.family ? r.members : undefined, `${audience.label}: ${m.href}`);
      }
    }
  }
});

test('a detail page below a member shows no tabs', () => {
  const links = visibleNavLinks(ADMIN_NAV_LINKS, INTERNSHIP);
  assert.equal(navTabsFor(links, '/admin/surveys/abc'), null);
  assert.equal(navTabsFor(links, '/admin/candidates/abc'), null);
  assert.equal(navTabsFor(links, '/admin'), null);
});

test('the menu stays short: a handful of daily rows, about thirty in all', () => {
  const all = { superAdmin: true, operator: true };
  for (const [caps, max] of [[INTERNSHIP, 32], [MARKETING, 26]]) {
    const { top, sections } = groupNavLinks(visibleNavLinks(ADMIN_NAV_LINKS, caps, all));
    assert.ok(top.length <= 8, `${top.length} daily rows: ${top.map((r) => r.link.href).join(', ')}`);
    const total = top.length + sections.reduce((n, s) => n + s.rows.length, 0);
    assert.ok(total <= max, `${total} rows, at most ${max}: put the new page into a family`);
  }
});

test('MARKETING shows no Mentoring group, and no group it cannot fill', () => {
  const { sections } = groupNavLinks(visibleNavLinks(ADMIN_NAV_LINKS, MARKETING, { superAdmin: true, operator: true }));
  assert.ok(!sections.some((s) => s.group === 'mentoring'));
});

test('group and family labels exist in every locale', () => {
  for (const [locale, d] of Object.entries(dictionaries)) {
    for (const g of NAV_GROUPS) assert.equal(typeof d.navGroups[g], 'string', `${locale}: navGroups.${g}`);
    // A family may go without a name of its own (it takes its first page's),
    // but a name for a family that does not exist is a leftover.
    for (const f of Object.keys(d.navFamilies)) assert.ok(f === 'tabsLabel' || f in NAV_FAMILIES, `${locale}: navFamilies.${f}`);
  }
});
