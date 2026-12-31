import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

// publicTemplates.ts imports `./mentoringAgreementDefault` without an extension.
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { TEMPLATES, TEMPLATE_LABELS, agreementBlocks, templatePath } = await import('../../src/lib/publicTemplates.ts');
const { SOLUTIONS } = await import('../../src/lib/solutions.ts');
const { DEFAULT_AGREEMENT_BODY } = await import('../../src/lib/mentoringAgreementDefault.ts');
const { locales } = await import('../../src/i18n/config.ts');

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

test('each template leads to an internship solution page, and PUBLIC_ROUTES lists exactly these pages', () => {
  for (const template of TEMPLATES) assert.ok(SOLUTIONS.some((s) => s.slug === template.solution && s.product === 'internship'), template.slug);
  const src = readFileSync(new URL('../../src/lib/publicRoutes.ts', import.meta.url), 'utf8');
  const listed = [...src.matchAll(/path: '(\/templates\/[^']+)'.*needs: 'default-vertical'/g)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), TEMPLATES.map((t) => templatePath(t.slug)).sort());
});
