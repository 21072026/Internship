import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

// publicTemplates.ts imports `./mentoringAgreementDefault` without an extension.
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { LEAD_LIST_FIELDS, PEOPLE_LIST_FIELDS, TEMPLATES, TEMPLATE_LABELS, agreementBlocks, listColumns, templatePath } = await import('../../src/lib/publicTemplates.ts');
const { SOLUTIONS } = await import('../../src/lib/solutions.ts');
const { DEFAULT_AGREEMENT_BODY } = await import('../../src/lib/mentoringAgreementDefault.ts');
const { locales } = await import('../../src/i18n/config.ts');
const { dictionaries } = await import('../../src/i18n/dictionaries.ts');
const { matchColumns } = await import('../../src/lib/importColumns.ts');
const { MARKETING_IMPORT_COLUMNS, makeMarketingValidator, stageNamesOf } = await import('../../src/lib/marketingImport.ts');
const { CANDIDATE_IMPORT_COLUMNS, candidateTable, validateCandidate } = await import('../../src/lib/csvImport.ts');
const { toCsv } = await import('../../src/lib/importFile.ts');
const { PROGRAM_TEMPLATES } = await import('../../src/lib/programTemplates.ts');

// The copy of these pages is outside the dictionaries, so `npm run check:i18n`
// does not see it: parity and length are checked here.

const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

test('every template speaks every language, with the same sheet', () => {
  const shape = (c) => [c.tips.length, ...c.sheet.map((b) => [b.kind, (b.labels ?? b.rows ?? []).length, (b.head ?? []).length, b.lines ?? 0].join(':'))];
  for (const template of TEMPLATES) {
    assert.deepEqual(Object.keys(template.copy).sort(), [...locales].sort(), template.slug);
    for (const l of locales) {
      assert.deepEqual(shape(template.copy[l]), shape(template.copy.en), `${template.slug} ${l}`);
      for (const text of strings(template.copy[l])) assert.ok(text.trim().length > 0, `${template.slug} ${l}`);
    }
  }
  assert.deepEqual(Object.keys(TEMPLATE_LABELS).sort(), [...locales].sort());
});

test('titles and snippets fit a search result', () => {
  for (const { slug, copy } of TEMPLATES) {
    for (const l of locales) {
      assert.ok(copy[l].metaTitle.length <= 60, `${slug} ${l}: title is ${copy[l].metaTitle.length} characters`);
      assert.ok(copy[l].metaDescription.length <= 160, `${slug} ${l}: description is ${copy[l].metaDescription.length} characters`);
    }
  }
});

test('the agreement on the page is the whole starter agreement of the product', () => {
  for (const l of locales) {
    const paragraphs = DEFAULT_AGREEMENT_BODY[l].split('\n\n').slice(2);
    assert.deepEqual(agreementBlocks(l).map((b) => `**${b.label}.** ${b.body}`), paragraphs);
  }
});

test('each template leads to a solution page of its product, and PUBLIC_ROUTES lists exactly these pages', () => {
  for (const template of TEMPLATES) assert.ok(SOLUTIONS.some((s) => s.slug === template.solution && s.product === (template.product ?? 'internship')), template.slug);
  const src = readFileSync(new URL('../../src/lib/publicRoutes.ts', import.meta.url), 'utf8');
  for (const [needs, product] of [['default-vertical', undefined], ['marketing-vertical', 'marketing']]) {
    const listed = [...src.matchAll(new RegExp(`path: '(/templates/[^']+)'.*needs: '${needs}'`, 'g'))].map((m) => m[1]);
    assert.deepEqual(listed.sort(), TEMPLATES.filter((t) => t.product === product).map((t) => templatePath(t.slug)).sort());
  }
});

test('the lead list and its examples go through the import as they are, in every language', () => {
  const list = TEMPLATES.find((t) => t.slug === 'sales-lead-list');
  const { stages } = PROGRAM_TEMPLATES.find((p) => p.stages.some((s) => s.key === 'LEAD_NEW'));
  const validate = makeMarketingValidator({
    stageKeys: stages.map((s) => s.key),
    stageNames: stageNamesOf(locales.map((l) => stages.map((s) => ({ key: s.key, label: s.labels[l] })))),
  });
  for (const l of locales) {
    const headers = LEAD_LIST_FIELDS.map((f) => dictionaries[l].importFile.accountFields[f]);
    const mapping = matchColumns(headers, MARKETING_IMPORT_COLUMNS);
    LEAD_LIST_FIELDS.forEach((f, i) => assert.equal(mapping[f], i, `${l}: ${f}`));
    const guide = list.copy[l].list.guide;
    const names = LEAD_LIST_FIELDS.map((f) => MARKETING_IMPORT_COLUMNS.find((c) => c.field === f).header);
    const row = validate({ row: 1, values: LEAD_LIST_FIELDS.map((f) => guide[f][1]) }, names);
    assert.equal(row.ok, true, `${l}: ${row.reason}`);
    assert.equal(row.value.stage, 'LEAD_CONTACTED', l);
    assert.ok(row.value.country && row.value.nextActionAt && row.value.nextActionNote, l);
    // Every stage the text names is one the import knows.
    for (const s of ['LEAD_NEW', 'LEAD_CONTACTED', 'LEAD_QUALIFIED', 'DEAL_WON', 'DEAL_LOST']) {
      assert.ok(guide.stage[0].includes(stages.find((x) => x.key === s).labels[l]), `${l}: ${s}`);
    }
  }
});

test('the intern tracker imports as it is: five columns are the person, none of the others is taken for one', () => {
  const tracker = TEMPLATES.find((t) => t.slug === 'intern-tracker');
  for (const l of locales) {
    const columns = listColumns(tracker.copy[l].list, dictionaries[l].importFile);
    assert.equal(columns.length, 12, l); // the copy says twelve
    const headers = columns.map(([header]) => header);
    const mapping = matchColumns(headers, CANDIDATE_IMPORT_COLUMNS);
    PEOPLE_LIST_FIELDS.forEach((f, i) => assert.equal(mapping[f], i, `${l}: ${f}`));
    assert.deepEqual([mapping.firstName, mapping.lastName], [null, null], l);
    const { rows } = candidateTable(toCsv([headers, columns.map((c) => c[2])]));
    const row = validateCandidate(rows[0]);
    assert.equal(row.ok, true, l);
    assert.deepEqual(PEOPLE_LIST_FIELDS.map((f) => row.value[f]), columns.slice(0, 5).map((c) => c[2]), l);
  }
});

test('the same tracker moves over with its pairs: mentor by name, first day and status', async () => {
  const R = await import('../../src/lib/migration/migrationRules.ts');
  const tracker = TEMPLATES.find((t) => t.slug === 'intern-tracker');
  for (const l of locales) {
    const columns = listColumns(tracker.copy[l].list, dictionaries[l].importFile);
    const headers = columns.map(([header]) => header);
    const people = R.suggestMapping('people', headers);
    PEOPLE_LIST_FIELDS.forEach((f, i) => assert.equal(people[f], headers[i], `${l}: ${f}`));
    assert.equal(people.role, undefined, l);
    assert.deepEqual(R.pairsWithin(headers, people), { mentorEmail: headers[6], menteeEmail: headers[1], startDate: headers[7], status: headers[9] }, l);
    // The example's status is a word the import knows.
    assert.deepEqual(R.statusStages(toCsv([headers, columns.map((c) => c[2])]), R.pairsWithin(headers, people)), [], l);
  }
});
