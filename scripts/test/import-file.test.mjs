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
  // What Excel shows is what is read: a computed amount is rounded to its format's decimals.
  assert.equal(numberText('45.225', fmt(4), false), '45.23');
  assert.equal(numberText('1.005', fmt(180, '#,##0.00 [$€-407];[Red]-#,##0.00 [$€-407]'), false), '1.01');
  assert.equal(numberText('-45.225', fmt(2), false), '-45.23');
  assert.equal(numberText('49', fmt(4), false), '49');
  assert.equal(numberText('0.125', fmt(10, '0.00%'), false), '0.1250');
  // Without one it stays exact, and never looks like a thousands group.
  assert.equal(numberText('45.225', fmt(0), false), '45.2250');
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

const { importFieldLabels } = await import('../../src/lib/marketingImportLabels.ts');
const { importReasonText } = await import('../../src/lib/importReasonText.ts');
const { makeMarketingValidator, stageNamesOf } = await import('../../src/lib/marketingImport.ts');
const { dictionaries } = await import('../../src/i18n/dictionaries.ts');

const wordsOf = (locale) => {
  const t = dictionaries[locale];
  return { reasons: t.importReasons, parts: t.peopleImport.marketingImport.parts, fields: t.importFile.accountFields };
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

test('"Name" beside "Vorname" is the surname, not the whole name', () => {
  assert.equal(parseImportCsv('Name;Vorname;E-Mail\nMüller;Eva;eva@x.test')[0].fullName, 'Eva Müller');
  assert.equal(parseImportCsv('Name;Vorname;E-Mail\nEva Müller;Eva;eva@x.test')[0].fullName, 'Eva Müller');
});

test('every refusal of the validator has a translation', () => {
  const n = { name: 'Örnek' };
  const refused = [
    { name: '' }, { ...n, country: 'Atlantis' }, { ...n, vat_id: 'x1' }, { ...n, locale: 'xx' }, { ...n, stage: 'NOPE' },
    { ...n, monthly_transactions: 'çok' }, { ...n, mrr: 'viel' }, { ...n, mrr: '49 CHF' }, { ...n, mrr: '49,90 TL' }, { ...n, mrr: '-5' }, { ...n, mrr: '999999999999' }, { ...n, channels: 'Pazar; X' },
    { ...n, contact_email: 'a@' }, { ...n, contact_email: 'x@import.local' }, { ...n, owner_email: 'yok@' }, { ...n, trial_ends_at: '01/03/2026' },
    { ...n, trial_started_at: '2026-03-02', trial_ends_at: '2026-03-01' }, { ...n, stage: 'LEAD_NEW', contract_ends_at: '2026-03-01' }, { ...n, city: 'x'.repeat(400) },
  ];
  for (const fields of refused) {
    const row = check(fields);
    assert.equal(row.ok, false, JSON.stringify(fields));
    for (const locale of ['tr', 'de']) assert.notEqual(importReasonText(row.reason, wordsOf(locale).reasons), row.reason, row.reason);
  }
});

test('a note names columns and stages the way the screen does', () => {
  const show = { fields: (names) => importFieldLabels(names, TR), stage: (key) => ({ LEAD_NEW: 'Yeni', LEAD_WON: 'Kazanıldı' })[key] ?? key };
  const note = (reason) => importReasonText(reason, TR.reasons, show);
  assert.equal(
    note('left alone: country, funnelRecord.trialEndsAt; stage "LEAD_NEW" not placed: the row has no primary contact e-mail'),
    'Olduğu gibi kaldı: Ülke, Deneme bitişi; “Yeni” aşaması verilmedi: satırda contact_email yok',
  );
  assert.equal(
    note('stage "X" is not one of this organization\'s pipeline stages (LEAD_NEW, LEAD_WON)'),
    'Sürecinde “X” diye bir aşama yok. Olası değerler: Yeni, Kazanıldı.',
  );
  assert.equal(note('contract_ends_at is only for a LEAD_WON row (got stage "LEAD_NEW")'), 'contract_ends_at yalnızca Kazanıldı aşamasında olabilir; bu satırda “Yeni” var.');
  assert.equal(importFieldLabels(['lead', 'name', 'pipelineStatus', 'value', 'lead.phone'], TR), 'ilgili kişi, Şirket adı, Aşama, Aylık gelir, İlgili kişinin telefonu');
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
    mentorships: [{ pipelineStatus: 'LEAD_QUALIFIED', value: { valueMinor: 123450, currency: 'EUR' }, startDate: day('2026-01-05'), trialStartedAt: day('2026-02-01'), trialEndsAt: day('2026-03-01'), contractEndsAt: null, nextActionAt: day('2026-04-02'), nextActionNote: 'Angebot nachfassen', mentor: { email: 'rep@acme.example' }, mentee: { city: 'Köln', preferredLanguage: 'tr', referralSource: 'Fuar' } }],
  };
  const label = (key) => ({ LEAD_QUALIFIED: 'Nitelikli' })[key] ?? key;
  for (const t of Object.values(dictionaries)) {
    const sheet = accountsSheet([{ ...account, lastContactAt: day('2026-05-06') }], 'x', { ...t.importFile.accountFields, lastContactAt: t.fileText.person.lastContact }, label);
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
    assert.equal(row.value.nextActionAt.toISOString().slice(0, 10), '2026-04-02');
    assert.equal(row.value.nextActionNote, 'Angebot nachfassen');
  }
  const foreign = accountsSheet([{ ...account, mentorships: [{ ...account.mentorships[0], value: { valueMinor: 4990, currency: 'CHF' } }] }], 'x', dictionaries.en.importFile.accountFields, label);
  const at = foreign.columns.indexOf(dictionaries.en.importFile.accountFields.mrr);
  assert.equal(check({ name: 'x', mrr: foreign.rows[0][at] }).ok, false);
});


test('"Name" beside "Firma" is the person, alone it is the company', () => {
  const of = (...header) => { const m = matchColumns(header, MARKETING_IMPORT_COLUMNS); return [m.name, m.contactName, m.contactFirstName]; };
  assert.deepEqual(of('Name', 'Firma', 'E-Mail'), [1, 0, null]);
  assert.deepEqual(of('Name', 'Vorname', 'Unternehmen'), [2, 0, 1]);
  assert.deepEqual(of('Name', 'E-Mail'), [0, null, null]);
  assert.deepEqual(of('Name', 'Ansprechpartner', 'Firma'), [0, 1, null]);
  assert.deepEqual(of('name', 'legal_name', 'contact_name'), [0, 2, null]);
});

test('a list with a title above its column names, and a file that starts with sep=', () => {
  const names = (text) => { const t = parseDelimited(text); return [t.header, t.rows.length, t.delimiter]; };
  assert.deepEqual(names('Kundenliste 2026\n\nFirma;E-Mail\nAcme;a@acme.example'), [['Firma', 'E-Mail'], 1, ';']);
  // As a workbook gives it: every line as wide as the table.
  assert.deepEqual(names('Kunden,,\nStand: 01.12.2026,,\nFirma,E-Mail,Telefon\nAcme,a@acme.example,1'), [['Firma', 'E-Mail', 'Telefon'], 1, ',']);
  assert.deepEqual(names('sep=;\r\nFirma;E-Mail\r\nAcme, Inc;a@acme.example'), [['Firma', 'E-Mail'], 1, ';']);

  // A mapped file is read a second time: one mapped column of three stays the header.
  const mapped = applyMapping('firma,sehir,branche\nAcme,Berlin,Retail\nBolt,Kiel,Food', MARKETING_IMPORT_COLUMNS, { name: 0 });
  assert.equal(parseDelimited(mapped).header[0], 'name');
  assert.equal(parseDelimited(mapped).rows.length, 2);

  // Lists with one column stay what they are, whatever their values hold.
  assert.deepEqual(names('Name\nKoch, Ada\nWeber, Ben')[0], ['Name']);
  assert.deepEqual(names('email\n\na@acme.example, b@acme.example\nc@acme.example')[0], ['email']);
  assert.deepEqual(names('Firma\n\nAcme;030 1234567\nBolt;030 7654321')[0], ['Firma']);
  // A header without a single row below it is no header.
  assert.deepEqual(names('Kunden\n\nFirma;E-Mail')[0], ['Kunden']);
});

test('the people import reads a list as a school or a company keeps it', () => {
  const [ada, bo] = parseImportCsv('Öğrenci;Tel;Mail adresi;Studienfach\n;-;Ada Lovelace <ada@x.test>;yok\nBo;030 1;mailto:bo@x.test;Informatik');
  assert.deepEqual([ada.fullName, ada.phone, ada.email, ada.department], ['Ada Lovelace', '', 'ada@x.test', '']);
  assert.deepEqual([bo.fullName, bo.phone, bo.email, bo.department], ['Bo', '030 1', 'bo@x.test', 'Informatik']);
});
