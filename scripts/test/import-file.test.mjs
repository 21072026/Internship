// What an import screen makes of a file before the engine sees it (#4371).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { decodeText, isDateFormat, numberText, readImportFile, toCsv } = await import('../../src/lib/importFile.ts');
const { applyMapping, hasHeaderRow, matchColumns } = await import('../../src/lib/importColumns.ts');
const { CANDIDATE_IMPORT_COLUMNS, parseImportCsv } = await import('../../src/lib/csvImport.ts');
const { MARKETING_IMPORT_COLUMNS } = await import('../../src/lib/marketingImportColumns.ts');
const { parseDelimited } = await import('../../src/lib/importPreview.ts');

test('a Turkish and a German Windows export keep their letters, UTF-8 and UTF-16 stay what they are', () => {
  const win = (...b) => new Uint8Array(b);
  assert.equal(decodeText(win(0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x20, 0xdf, 0x20, 0x80)), 'Müller ß €');
  assert.equal(decodeText(win(0xde, 0x65, 0x6e, 0x20, 0xd0, 0xf0, 0xdd, 0xfd, 0xfe)), 'Şen Ğğİış');
  assert.equal(decodeText(new TextEncoder().encode('﻿Şen Müller')), 'Şen Müller');
  assert.equal(decodeText(new Uint8Array(Buffer.from('﻿Şen', 'utf16le'))), 'Şen');
});

test('an old .xls and a broken workbook are named, not imported as noise', async () => {
  await assert.rejects(readImportFile(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1])])), { code: 'old_excel' });
  await assert.rejects(readImportFile(new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0])])), { code: 'unreadable' });
});

test('numbers: a day, a padded postcode, a long id, a float', () => {
  const fmt = (id, code = '') => ({ id, code });
  assert.equal(numberText('46023', fmt(14), false), '2026-01-01');
  assert.equal(numberText('1', fmt(14), false), '1900-01-01');
  assert.equal(numberText('44561', fmt(14), true), '2026-01-01');
  assert.equal(numberText('46023.75', fmt(170, 'dd\\.mm\\.yyyy hh:mm'), false), '2026-01-01');
  assert.equal(numberText('1067', fmt(171, '00000'), false), '01067');
  assert.equal(numberText('4.91701112222E+11', fmt(0), false), '491701112222');
  assert.equal(numberText('0.30000000000000004', fmt(0), false), '0.3');
  assert.equal(isDateFormat('#,##0.00 "Day"'), false);
  assert.equal(isDateFormat('[Red]General'), false);
});

test('the CSV written is the CSV read', () => {
  const rows = [['a', 'b'], ['x "y"', 'one\ntwo'], [' pad', 'k;l,m']];
  const back = parseDelimited(toCsv(rows));
  assert.deepEqual([back.header, ...back.rows.map((r) => r.values)], rows);
});

test('columns are found by their Turkish, German and English names', () => {
  const people = matchColumns(['Soyadı', 'Adı', 'E-Posta', 'Cep Telefonu', 'Not'], CANDIDATE_IMPORT_COLUMNS);
  assert.deepEqual([people.lastName, people.firstName, people.email, people.phone, people.fullName], [0, 1, 2, 3, null]);
  const accounts = matchColumns(['Firma', 'USt-ID', 'Straße', 'Ansprechpartner', 'E-Mail'], MARKETING_IMPORT_COLUMNS);
  assert.deepEqual([accounts.name, accounts.vatId, accounts.contactName, accounts.contactEmail], [0, 1, 3, 4]);
});

test('a list with first and last name, in German, is read as people', () => {
  assert.deepEqual(parseImportCsv('Vorname;Nachname;E-Mail;Stadt\nEva;Weber;eva@demo.example.com;Köln'), [
    { row: 1, fullName: 'Eva Weber', email: 'eva@demo.example.com', phone: '', university: '', department: '' },
  ]);
});

test('a corrected mapping renames its columns and leaves the unknown ones alone', () => {
  const text = 'email,Second mail,merchant key\na@x.test,b@x.test,k1';
  const mapping = { ...matchColumns(['email', 'Second mail', 'merchant key'], MARKETING_IMPORT_COLUMNS), contactEmail: 1 };
  assert.equal(applyMapping(text, MARKETING_IMPORT_COLUMNS, mapping), ',contact_email,merchant key\na@x.test,b@x.test,k1');
});

test('a list without a header is not offered a mapping', () => {
  assert.equal(hasHeaderRow(parseDelimited('Eva Weber,eva@x.test'), CANDIDATE_IMPORT_COLUMNS), false);
  assert.equal(hasHeaderRow(parseDelimited('Ad Soyad,E-posta'), CANDIDATE_IMPORT_COLUMNS), true);
});

// ── The accounts importer's notes, in the reader's language ──────────────────

const { importReasonText, importFieldLabels } = await import('../../src/lib/marketingImportReasons.ts');
const { makeMarketingValidator, stageNamesOf } = await import('../../src/lib/marketingImport.ts');
const { dictionaries } = await import('../../src/i18n/dictionaries.ts');
const { readFileSync } = await import('node:fs');

const wordsOf = (locale) => {
  const t = dictionaries[locale];
  const m = t.peopleImport.marketingImport;
  return { reasons: m.reasons, parts: m.parts, fields: t.importFile.accountFields };
};
const TR = wordsOf('tr');
const validate = makeMarketingValidator({
  stageKeys: ['LEAD_NEW', 'LEAD_QUALIFIED'],
  stageNames: stageNamesOf([[{ key: 'LEAD_NEW', label: 'Yeni' }, { key: 'LEAD_QUALIFIED', label: 'Nitelikli' }], [{ key: 'LEAD_QUALIFIED', label: 'Qualifiziert' }]]),
});
const check = (fields) => validate({ row: 1, values: Object.values(fields) }, Object.keys(fields));

test('a country and a stage may be written by name', () => {
  const row = check({ name: 'Örnek', country: 'Almanya', stage: 'qualifiziert' });
  assert.equal(row.ok, true);
  assert.deepEqual([row.value.country, row.value.stage], ['DE', 'LEAD_QUALIFIED']);
  assert.equal(stageNamesOf([[{ key: 'A', label: 'Offen' }, { key: 'B', label: 'offen' }]]).size, 0);
});

test('an amount may say that it is in euros', () => {
  for (const mrr of ['1.234,50 €', 'EUR 1234.50', '1234,5 eur']) assert.equal(check({ name: 'x', mrr }).value.mrrMinor, 123450, mrr);
});

test('every refusal of the validator has a translation', () => {
  const n = { name: 'Örnek' };
  const refused = [
    { name: '' }, { ...n, country: 'Atlantis' }, { ...n, vat_id: 'x1' }, { ...n, locale: 'xx' }, { ...n, stage: 'NOPE' },
    { ...n, monthly_transactions: 'çok' }, { ...n, mrr: '???' }, { ...n, mrr: '49 CHF' }, { ...n, mrr: '49,90 TL' }, { ...n, mrr: '-5' }, { ...n, mrr: '999999999999' }, { ...n, channels: 'Pazar; X' },
    { ...n, contact_email: 'yok' }, { ...n, contact_email: 'x@import.local' }, { ...n, owner_email: 'yok' }, { ...n, trial_ends_at: '01.03.2026' },
    { ...n, trial_started_at: '2026-03-02', trial_ends_at: '2026-03-01' }, { ...n, stage: 'LEAD_NEW', contract_ends_at: '2026-03-01' }, { ...n, city: 'x'.repeat(400) },
  ];
  for (const fields of refused) {
    const row = check(fields);
    assert.equal(row.ok, false, JSON.stringify(fields));
    for (const locale of ['tr', 'de']) assert.notEqual(importReasonText(row.reason, wordsOf(locale)), row.reason, row.reason);
  }
  // Every reject() in the source is one of the shapes above.
  const source = readFileSync(new URL('../../src/lib/marketingImport.ts', import.meta.url), 'utf8');
  assert.equal(source.match(/return reject\(/g).length, 18, 'a new refusal needs a rule in marketingImportReasons.ts and a case here');
});

test('the planner’s notes are translated one by one, with the reader’s names for the columns', () => {
  assert.equal(
    importReasonText('left alone: country, funnelRecord.trialEndsAt; stage "X" not placed: the row has no primary contact e-mail', TR),
    'Olduğu gibi bırakıldı: Ülke, Deneme bitişi. “X” aşaması verilmedi: satırda ilgili kişinin e-postası yok.',
  );
  assert.equal(
    importReasonText('trial_ends_at would be before trial_started_at (the record keeps its trial_started_at; fix the file or run with overwrite)', TR),
    TR.reasons.trialOrderStored,
  );
  assert.equal(importReasonText('P2002: Unique constraint failed', TR), 'P2002: Unique constraint failed');
  assert.equal(importFieldLabels(['lead', 'name', 'pipelineStatus', 'value', 'lead.phone'], TR), 'ilgili kişi, Hesap adı, Aşama, Aylık gelir, İlgili kişinin telefonu');
  // Every note the planner can push matches a rule: its template, with the values filled in.
  const source = readFileSync(new URL('../../src/lib/marketingImport.ts', import.meta.url), 'utf8');
  const planner = source.slice(source.indexOf('function matchAccount<'), source.indexOf('export async function applyPlannedAccounts'));
  const notes = [...planner.matchAll(/(?:warnings\.push\(|refuse\([^`']*?|skip\([^`']*?|reason: |refused: )\s*(`(?:[^`$]|\$\{(?:[^{}`]|`[^`]*`)*\}|\$(?!\{))*`|'[^']*')/g)].map((m) =>
    m[1].slice(1, -1).replace(/^\$\{inFile\.reason\}/, 'external_id "1" and vat_id name two different accounts').replace(/^\$\{endAfter[^}]*\}/, 'trial_ends_at').replace(/\(\$\{windowEnd[^}]*\}\)/, '(2026-01-01)').replace(/from \$\{startAfter[^}]*\}/, 'from the import day').replace(/before trial_started_at\$\{.*$/s, 'before trial_started_at').replace(/\$\{(?:[^{}`]|`[^`]*`)*\}/g, '1'),
  );
  // A `kind` is a word, a note is a sentence.
  notes.splice(0, notes.length, ...notes.filter((note) => note.includes(' ')));
  assert.ok(notes.length >= 15, `found ${notes.length}`);
  for (const note of notes) assert.notEqual(importReasonText(note, TR), note, note);
});

// ── The exported account file is importable (#4376) ─────────────────────────

const { accountsSheet } = await import('../../src/lib/reports/companySheets.ts');

test('every column name the app shows is recognized by the import it belongs to', () => {
  for (const [locale, t] of Object.entries(dictionaries)) {
    for (const [fields, columns] of [[t.importFile.accountFields, MARKETING_IMPORT_COLUMNS], [t.importFile.peopleFields, CANDIDATE_IMPORT_COLUMNS]]) {
      const labels = Object.entries(fields);
      const mapping = matchColumns(labels.map(([, label]) => label), columns);
      labels.forEach(([field], i) => assert.equal(mapping[field], i, `${locale}: ${field}`));
    }
  }
});

test('an exported account comes back through the import as the same row', () => {
  const day = (s) => new Date(`${s}T00:00:00Z`);
  const account = {
    name: 'Örnek Ticaret A.Ş.', vatId: 'DE811234567', country: 'DE', industry: 'Handel', size: null, address: null,
    contactName: 'Ada Örnek', contactEmail: 'ada@ornek.example', contactPhone: '+49 30 1', externalId: 'x-1', channels: [{ channel: 'amazon' }, { channel: 'ebay' }],
    mentorships: [{ pipelineStatus: 'LEAD_QUALIFIED', value: { valueMinor: 123450, currency: 'EUR' }, startDate: day('2026-01-05'), trialStartedAt: day('2026-02-01'), trialEndsAt: day('2026-03-01'), contractEndsAt: null, mentor: { email: 'rep@acme.example' }, mentee: { city: 'Köln', preferredLanguage: 'tr', referralSource: 'Fuar' } }],
  };
  const label = (key) => ({ LEAD_QUALIFIED: 'Nitelikli' })[key] ?? key;
  for (const t of Object.values(dictionaries)) {
    const sheet = accountsSheet([account], 'x', t.importFile.accountFields, label);
    const text = toCsv([sheet.columns, ...sheet.rows]);
    const table = parseDelimited(applyMapping(text, MARKETING_IMPORT_COLUMNS, matchColumns(sheet.columns, MARKETING_IMPORT_COLUMNS)));
    const row = validate(table.rows[0], table.header);
    assert.equal(row.ok, true, row.reason);
    const { name, vatId, country, city, stage, mrrMinor, ownerEmail, channels, externalId, contactEmail, locale } = row.value;
    assert.deepEqual(
      { name, vatId, country, city, stage, mrrMinor, ownerEmail, channels, externalId, contactEmail, locale },
      { name: account.name, vatId: 'DE811234567', country: 'DE', city: 'Köln', stage: 'LEAD_QUALIFIED', mrrMinor: 123450, ownerEmail: 'rep@acme.example', channels: ['amazon', 'ebay'], externalId: 'x-1', contactEmail: 'ada@ornek.example', locale: 'tr' },
    );
    assert.equal(row.value.trialEndsAt.toISOString().slice(0, 10), '2026-03-01');
  }
  const foreign = accountsSheet([{ ...account, mentorships: [{ ...account.mentorships[0], value: { valueMinor: 4990, currency: 'CHF' } }] }], 'x', dictionaries.en.importFile.accountFields, label);
  const at = foreign.columns.indexOf(dictionaries.en.importFile.accountFields.mrr);
  assert.equal(check({ name: 'x', mrr: foreign.rows[0][at] }).ok, false);
});

test('a note that lists stages names them the way the pipeline does', () => {
  const words = { ...TR, stages: { LEAD_NEW: 'Yeni', LEAD_WON: 'Kazanıldı' } };
  const refused = importReasonText('stage "foo" is not one of this organization\'s pipeline stages (LEAD_NEW, LEAD_WON)', words);
  assert.match(refused, /foo.*Yeni, Kazanıldı/);
  assert.doesNotMatch(refused, /LEAD_/);
  assert.match(importReasonText('stage "LEAD_WON" not placed: the row has no primary contact e-mail', words), /Kazanıldı/);
});
