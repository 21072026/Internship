// A text on screen is read by a customer, who can neither set a variable on the
// server nor open a file of this repository. Such a sentence says what the
// reader can do instead. The few texts only an operator sees are listed here.
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictionaries } from '../../src/i18n/dictionaries.ts';
import { locales } from '../../src/i18n/config.ts';

const OPERATOR_ONLY = new Set([
  'operations.trackerOff', // the operations console, super admin only
  'integrations.videoAllowanceUnmetered', // the deployment's video allowance, super admin only
  'ai.docsLink', // a link to the public repository, labelled as one
]);
const SERVER_WORDS = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\bdocs\/[\w-]+\.md\b/;

const texts = (node, path = []) =>
  typeof node === 'string'
    ? [[path.join('.'), node]]
    : Object.entries(node ?? {}).flatMap(([key, value]) => texts(value, [...path, key]));

for (const locale of locales) {
  test(`${locale}: no text names a server variable, a code constant or a repository file`, () => {
    const found = texts(dictionaries[locale]).filter(([key, text]) => !OPERATOR_ONLY.has(key) && SERVER_WORDS.test(text));
    assert.deepEqual(found, []);
  });
}
