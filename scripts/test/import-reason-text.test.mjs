// The import engines write their row notes in English; the screens word them from
// `t.importReasons` (src/lib/importReasonText.ts). The link between the two is the
// SHAPE of a sentence, so this file reads every reason out of the engines' source
// and fails when one of them has no entry — a reworded or new reason would
// otherwise fall back to English on a Turkish or German screen, silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import ts from 'typescript';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { importReasonText } = await import('../../src/lib/importReasonText.ts');
const { getDictionary } = await import('../../src/i18n/dictionaries.ts');
const { locales } = await import('../../src/i18n/config.ts');

/** Every text an expression can produce, with `7` standing in for each value. */
function texts(node) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return texts(node.expression);
  if (ts.isConditionalExpression(node)) return [...texts(node.whenTrue), ...texts(node.whenFalse)];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (heads, span) => heads.flatMap((h) => texts(span.expression).map((v) => h + v + span.literal.text)),
      [node.head.text],
    );
  }
  return ['7'];
}
const isText = (node) => ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);

function reasonsIn(file) {
  const source = ts.createSourceFile(file, readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const name = node.expression.getText(source);
      const last = node.arguments[node.arguments.length - 1];
      if (['reject', 'refuse', 'skip', 'warnings.push'].includes(name) && isText(last)) found.push(...texts(last));
    }
    if (ts.isPropertyAssignment(node) && ['reason', 'refused'].includes(node.name.getText(source)) && isText(node.initializer)) {
      found.push(...texts(node.initializer));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// `7 (conflicts with …)` is a reason of its own plus the in-file suffix.
const known = (reason) => !reason.startsWith('7 (conflicts');

for (const [file, atLeast] of [
  ['src/lib/marketingImport.ts', 35],
  ['src/lib/klaviyoRule.ts', 3],
  ['src/lib/klaviyoSync.ts', 5],
]) {
  test(`${file}: every row note has words in every language`, () => {
    const reasons = reasonsIn(file).filter(known);
    assert.ok(reasons.length >= atLeast, `only ${reasons.length} reasons found — did the engine change shape?`);
    for (const locale of locales) {
      const copy = getDictionary(locale).importReasons;
      const raw = Object.fromEntries(Object.keys(copy).map((k) => [k, `[${k}]`]));
      for (const reason of reasons) {
        assert.match(importReasonText(reason, raw), /^\[\w+\]$/, `no entry for: ${reason}`);
        assert.doesNotMatch(importReasonText(reason, copy), /\{\w+\}/, `${locale}: a placeholder is left in: ${reason}`);
      }
    }
  });
}

const tr = getDictionary('tr').importReasons;
const en = getDictionary('en').importReasons;

test('the values of the file are carried over as they are', () => {
  assert.equal(
    importReasonText('external_id "A{value}" differs from the external id "B" of the account this row matches', en),
    'The matching company already has another external_id: “B”, not “A{value}”.',
  );
});

test('joined notes are worded one by one, and an unknown one stays', () => {
  assert.equal(
    importReasonText('left alone: name, country; left alone: estimated value (mrr); something new', tr),
    `${tr.leftAlone.replace('{fields}', 'name, country')}; ${tr.valueLeftAlone}; something new`,
  );
});

test('a refusal with a semicolon of its own is one sentence', () => {
  const reason = 'trial_ends_at would be before trial_started_at (the record keeps its trial_ends_at; fix the file or run with overwrite)';
  assert.equal(importReasonText(reason, tr), tr.trialKeeps.replace('{fields}', 'trial_ends_at'));
});

test('a conflict inside the file says so', () => {
  const reason = 'external_id "X" and vat_id name two different accounts (conflicts with an earlier row of this file)';
  assert.equal(importReasonText(reason, tr), `${tr.externalVsVat.replace('{value}', 'X')} ${tr.inFile}`);
});

test('a database error and a paused feed', () => {
  assert.equal(importReasonText('P2002: Unique constraint failed', tr), 'P2002: Unique constraint failed');
  assert.equal(importReasonText('Paused after 5 failed runs in a row. Last error: HTTP 500', en), '5 runs in a row failed. Last error: HTTP 500');
});
