// A browser form shows its schema's message under the field. zod words its
// defaults in English and so did several schemas: a Turkish or German visitor
// read "Invalid email address" on the sign-in page. So a schema carries a code
// (`fieldErrorText()`, `profileFieldErrorText()`) or a text built from `t`.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fieldErrorText } from '../../src/lib/fieldErrorText.ts';

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);
const files = walk('src').map((path) => [path, readFileSync(path, 'utf8')]).filter(([, text]) => text.includes('zodResolver('));

/** Fields whose schema message is already a sentence of the dictionary. */
const WORDED = new Map([
  ['src/components/forms/CompanyForm.tsx', 'buildCompanySchema(t)'],
  ['src/app/auth/register/RegisterClient.tsx', 'errors.password?.message'],
]);

test('no form schema words its own message', () => {
  assert.ok(files.length >= 8);
  const offenders = files.flatMap(([path, text]) =>
    [...text.matchAll(/(?:\.(?:min|max|email|url|int|refine)\([^\n]*?|error: )'([A-Z][^']* [^']*)'/g)].map((m) => `${path}: ${m[1]}`));
  // ApplyMentorForm and RegisterClient render t.….consentRequired, never this text.
  assert.deepEqual(offenders.filter((o) => !o.endsWith(': Consent is required')), []);
});

test('a raw schema message is never rendered', () => {
  const offenders = files.flatMap(([path, text]) =>
    [...text.matchAll(/error=\{((?:\w+\.formState\.)?errors\.\w+\?\.message)\}/g)]
      .filter((m) => !(WORDED.has(path) && (text.includes('buildCompanySchema(t)') || m[1] === WORDED.get(path))))
      .map((m) => `${path}: ${m[1]}`));
  assert.deepEqual(offenders, []);
});

test('an unknown message reads as "not valid", never as zod wrote it', () => {
  const texts = { required: 'R', email: 'E', mismatch: 'M', number: 'N', tooLong: 'L', invalid: 'I' };
  assert.equal(fieldErrorText('email', texts), 'E');
  assert.equal(fieldErrorText('Invalid input: expected string', texts), 'I');
  assert.equal(fieldErrorText('toString', texts), 'I');
  assert.equal(fieldErrorText(undefined, texts), undefined);
});
