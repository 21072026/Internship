// The files people download from the admin screens: names, headers and cells.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { dictionaries } = await import('../../src/i18n/dictionaries.ts');
const { applyVerticalOverlay } = await import('../../src/i18n/verticalOverlays.ts');
const { candidatesSheet } = await import('../../src/lib/reports/candidatesSheet.ts');
const { matchColumns } = await import('../../src/lib/importColumns.ts');
const { CANDIDATE_IMPORT_COLUMNS } = await import('../../src/lib/csvImport.ts');
const { csvTime } = await import('../../src/lib/csvCell.ts');

const texts = Object.entries(dictionaries).flatMap(([locale, base]) =>
  ['INTERNSHIP', 'MARKETING'].map((vertical) => [`${locale} ${vertical}`, applyVerticalOverlay(base, locale, vertical, { product: 'x' }), vertical]));

test('every sheet name is one Excel accepts, and no two in a workbook are the same', () => {
  for (const [name, t] of texts) {
    const sheets = [...Object.values(t.fileText.sheets), t.dealValue.card.sheet].map((s) => s.toLowerCase());
    for (const s of sheets) assert.ok(s.length > 0 && s.length <= 31 && !/[:\\/?*[\]]/.test(s), `${name}: ${s}`);
    assert.equal(new Set(sheets).size, sheets.length, name);
  }
});

const person = {
  fullName: 'Ada Örnek', email: 'mentee.ada.1f@import.local', university: 'Uni', skills: ['SQL'],
  company: { contactEmail: 'ada@acme.example' },
  source: { name: 'Fair' }, tags: [{ tag: { name: 'vip' } }, { tag: { name: '2026' } }],
  menteeRelations: [{ id: 'r1', pipelineStatus: 'X', lastContactAt: '2026-12-30T21:05:44.123Z', mentor: { fullName: 'Rep' }, company: { name: 'Acme' }, project: { name: 'Site' } }],
};

test('a lead leaves with its real address and without study columns', () => {
  for (const [name, t, vertical] of texts) {
    const sheet = candidatesSheet([person], (k) => k, t.fileText, vertical === 'INTERNSHIP', new Map([['r1', { valueMinor: 9950, currency: 'EUR' }]]));
    const cell = (key) => sheet.rows[0][sheet.columns.indexOf(t.fileText.person[key])];
    assert.equal(cell('email'), 'ada@acme.example', name);
    assert.equal(cell('company'), 'Acme', name);
    assert.equal(cell('lastContact'), '2026-12-30 21:05', name);
    assert.equal(cell('university'), vertical === 'INTERNSHIP' ? 'Uni' : undefined, name);
    assert.equal(cell('project'), vertical === 'INTERNSHIP' ? 'Site' : undefined, name);
    assert.equal(cell('value'), vertical === 'INTERNSHIP' ? undefined : 99.5, name);
    assert.equal(cell('source'), 'Fair', name);
    assert.equal(cell('tags'), 'vip; 2026', name);
    assert.equal(new Set(sheet.columns).size, sheet.columns.length, name);
  }
});

test('an exported candidate list is recognized by the candidate import', () => {
  for (const [name, t, vertical] of texts) {
    if (vertical !== 'INTERNSHIP') continue;
    const p = t.fileText.person;
    const { columns } = candidatesSheet([], (k) => k, t.fileText, true);
    const at = matchColumns(columns, CANDIDATE_IMPORT_COLUMNS);
    for (const [field, label] of [['fullName', p.name], ['email', p.email], ['phone', p.phone], ['university', p.university], ['department', p.department]]) {
      assert.equal(columns[at[field]], label, `${name}: ${field}`);
    }
  }
});

test('an instant is written as a date a spreadsheet reads', () => {
  assert.equal(csvTime(new Date('2026-12-30T21:05:44.123Z')), '2026-12-30 21:05');
  assert.equal(csvTime(null), '');
});
