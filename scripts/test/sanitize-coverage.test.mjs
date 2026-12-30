// The preview sanitiser reaches every column about a person (#4577).
//
// `scripts/sanitize-db.mjs` turns a copy of production into preview data. Its
// inventory was a list in a comment, and thirty tables arrived after it. The
// erasure guard already makes every column name a decision; this ties the
// sanitiser to that list, so the next column is asked about both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DECISIONS, NAMED_DECISIONS, NOT_ABOUT_A_PERSON } from '../check-erasure-coverage.mjs';

const source = readFileSync(new URL('../sanitize-db.mjs', import.meta.url), 'utf8')
  .replace(/^\/\*\*[\s\S]*?\*\//gm, '')
  .replace(/^\s*\/\/.*$/gm, '');

// Has an erasure decision of its own kind, and stays in a sanitised copy.
const STAYS = {
  'SettingChange.oldValue': 'configuration history; personal values are stored as [redacted]',
  'SettingChange.newValue': 'configuration history; personal values are stored as [redacted]',
  'SupportReportFile.filename': 'cascades with SupportReport, which is deleted',
  'CompanyInquiry.openRoles': "the company's roles",
  'CompanyInquiry.marketplaces': "the company's sales channels",
  'CompanyInquiry.referrer': 'origin and path of our own referring page',
  'ExternalCampaignStat.statistics': 'aggregate counts; goes with its connection',
};

const lc = (name) => name[0].toLowerCase() + name.slice(1);

/** Deleted as a whole table, or named inside one of its updates. */
export function handled(column, src = source) {
  const [model, field] = column.split('.');
  if (src.includes(`prisma.${lc(model)}.deleteMany({})`)) return true;
  const starts = [...src.matchAll(new RegExp(`prisma\\.${lc(model)}\\.update(?:Many)?\\(`, 'g'))];
  return starts.some((m) => {
    // The call's own argument, by bracket depth: the next table's columns do not count.
    let depth = 0;
    let end = m.index + m[0].length - 1;
    for (; end < src.length; end++) {
      if (src[end] === '(') depth++;
      if (src[end] === ')' && --depth === 0) break;
    }
    return new RegExp(`\\b${field}\\b`).test(src.slice(m.index, end));
  });
}

test('every column about a person, and every credential, is deleted or overwritten', () => {
  const missing = [...DECISIONS, ...NAMED_DECISIONS]
    .filter(([column, decision]) => !NOT_ABOUT_A_PERSON.has(decision) && !(column in STAYS) && !handled(column))
    .map(([column]) => column);
  assert.deepEqual(missing, [], 'handle it in scripts/sanitize-db.mjs, or give the reason in STAYS');
});

test('the check reads one call, not the whole file', () => {
  const src = 'prisma.a.updateMany({ data: { x: null } }); prisma.b.updateMany({ data: { y: fn(1) } });';
  assert.equal(handled('A.x', src), true);
  assert.equal(handled('A.y', src), false);
  assert.equal(handled('B.y', src), true);
  assert.equal(handled('C.z', 'prisma.c.deleteMany({})'), true);
  // A filtered delete leaves rows behind.
  assert.equal(handled('C.z', 'prisma.c.deleteMany({ where: { old: true } })'), false);
});
