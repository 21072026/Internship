import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { test, expect } from '@playwright/test';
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

// The admin's own tools are not covered yet; a daily screen must not join them.
const NOT_YET = new Set([
  'src/components/ApiExplorer.tsx',
  'src/components/ContactForgetForm.tsx',
  'src/components/DocumentRequirementsAdmin.tsx',
  'src/components/EvaluationFrameworkEditor.tsx',
  'src/components/RoleConvertButton.tsx',
  'src/components/StageSlaEditor.tsx',
  'src/components/TargetedEmailComposer.tsx',
  'src/components/UserEraseForm.tsx',
  'src/components/UserQuickActions.tsx',
  'src/components/billing/BillingFeaturesTab.tsx',
  'src/components/forms/CompanyForm.tsx',
]);

function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'api' || e.name === 'admin' ? [] : screens(path);
    return e.name.endsWith('.tsx') ? [path] : [];
  });
}

test('no daily screen prints the raw error of a response', { tag: '@smoke' }, () => {
  const root = process.cwd();
  const raw = /\b(?:data|body|d|json)\??\.error\s*(?:\|\||\?\?)|\(await res\.json\(\)[^;\n]*\)\??\.error\s*(?:\|\||\?\?)|instanceof Error \? \w+\.message : '/;
  const hits = [join(root, 'src/app'), join(root, 'src/components')]
    .flatMap(screens)
    .map((file) => relative(root, file))
    .filter((file) => !NOT_YET.has(file) && raw.test(readFileSync(join(root, file), 'utf8')));
  expect(hits).toEqual([]);
});
