import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { test, expect } from '@playwright/test';
import { adminFailure } from '@/lib/adminFailure';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { isPastTime } from '@/lib/pastTime';
import { dictionaries } from '@/i18n/dictionaries';

// A refused request is worded for its reader (#4188): the code first, then the
// status, never the server's English sentence.

const tr = dictionaries.tr;

test('the code decides, then the status, and a caller may add its own', { tag: '@smoke' }, () => {
  expect(apiFailure({ status: 409 }, { error: 'An account with this email already exists', code: 'email_taken' }, tr)).toBe(tr.apiErrors.codes.email_taken);
  expect(apiFailure({ status: 400 }, { code: 'file_too_large', maxMb: 5 }, tr)).toContain('5 MB');
  expect(apiFailure({ status: 409 }, { error: 'Whatever' }, tr)).toBe(tr.apiErrors.conflict);
  expect(apiFailure({ status: 429 }, null, tr)).toBe(tr.apiErrors.tooMany);
  expect(apiFailure({ status: 422 }, { code: 'constructor' }, tr)).toBe(tr.apiErrors.invalid);
  expect(apiFailure({ status: 403 }, {}, tr)).toBe(tr.common.forbidden);
  expect(apiFailure({ status: 500 }, { error: 'Internal server error' }, tr, { fallback: 'Kaydedilemedi' })).toBe('Kaydedilemedi');
  expect(apiFailure({ status: 409 }, { code: 'x' }, tr, { codes: { x: 'Kendi metni' } })).toBe('Kendi metni');
});

test('a refusal that names only the address says so', { tag: '@smoke' }, () => {
  const refused = (fieldErrors: Record<string, string[]>) => apiFailure({ status: 400 }, { error: 'Validation failed', details: { formErrors: [], fieldErrors } }, tr);
  expect(refused({ contactEmail: ['Invalid email'] })).toBe(tr.common.fieldErrors.email);
  expect(refused({ contactEmail: ['Invalid email'], name: ['Required'] })).toBe(tr.apiErrors.invalid);
  expect(refused({})).toBe(tr.apiErrors.invalid);
});

test('an admin screen adds its own refusals to the shared ones', { tag: '@smoke' }, () => {
  expect(adminFailure({ status: 400 }, { error: 'Your password is incorrect', code: 'password_incorrect' }, tr)).toBe(tr.adminErrors.password_incorrect);
  expect(adminFailure({ status: 409 }, { code: 'email_taken' }, tr)).toBe(tr.apiErrors.codes.email_taken);
  expect(adminFailure({ status: 409 }, { code: 'name_taken' }, tr, { codes: { name_taken: 'Kendi metni' } })).toBe('Kendi metni');
});

test('only an error written for the reader is shown', { tag: '@smoke' }, () => {
  expect(shownMessage(new ShownError('Dosya çok büyük'), 'Olmadı')).toBe('Dosya çok büyük');
  expect(shownMessage(new TypeError('Failed to fetch'), 'Olmadı')).toBe('Olmadı');
});

test('a time is past only after the grace, and nothing typed is not past', { tag: '@smoke' }, () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  expect(isPastTime('2026-12-22T11:56:00Z', now)).toBe(false);
  expect(isPastTime('2026-12-22T11:50:00Z', now)).toBe(true);
  expect(isPastTime('', now)).toBe(false);
  expect(isPastTime('not a date', now)).toBe(false);
});

// Diagnostics an operator reads on purpose: the API explorer shows the API's own
// answer, and the SMTP and audit-drain tests show what the other server said. The
// merge endpoint answers with a code in `error`, which its screen looks up.
const RAW_ON_PURPOSE = new Set([
  'src/app/admin/duplicates/DuplicateQueue.tsx',
  'src/app/admin/settings/page.tsx',
  'src/components/ApiExplorer.tsx',
  'src/components/admin/AuditDrainsCard.tsx',
]);

function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'api' ? [] : screens(path);
    return e.name.endsWith('.tsx') ? [path] : [];
  });
}

test('no screen prints the raw error of a response', { tag: '@smoke' }, () => {
  const root = process.cwd();
  const raw = /\b(?:data|body|d|json)\??\.error\s*(?:\|\||\?\?)|\(await res\.json\(\)[^;\n]*\)\??\.error\s*(?:\|\||\?\?)|instanceof Error \? \w+\.message : '/;
  const hits = [join(root, 'src/app'), join(root, 'src/components')]
    .flatMap(screens)
    .map((file) => relative(root, file))
    .filter((file) => !RAW_ON_PURPOSE.has(file) && raw.test(readFileSync(join(root, file), 'utf8')));
  expect(hits).toEqual([]);
});
