// What the pair reads of the starter agreement. No Next, no DB.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { agreementForPair, DEFAULT_AGREEMENT_BODY } = await import('../../src/lib/mentoringAgreementDefault.ts');

test('the operator’s note is left out, and nothing else', () => {
  for (const [locale, body] of Object.entries(DEFAULT_AGREEMENT_BODY)) {
    const shown = agreementForPair(body);
    assert.match(shown, /^## /, locale);
    assert.equal(body.slice(body.indexOf('## ')), shown, locale);
  }
});

test('a text somebody wrote is shown as written', () => {
  for (const own of ['## Our agreement\n\nText.', '**Template** for all teams.\n\nText.', '']) assert.equal(agreementForPair(own), own);
});
