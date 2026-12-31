import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { publicEntryPath } = await import('../../src/lib/publicRoutes.ts');

test('a listed page is kept without its language and its query', () => {
  assert.equal(publicEntryPath('/'), '/');
  assert.equal(publicEntryPath('/de'), '/');
  assert.equal(publicEntryPath('/de/templates/weekly-internship-report?utm_source=x#top'), '/templates/weekly-internship-report');
  assert.equal(publicEntryPath('/pricing/'), '/pricing');
});

test('an unlisted address is cut to its section or dropped: it can name a person or carry a token', () => {
  assert.equal(publicEntryPath('/employers/acme-sales/jobs/abc'), '/employers');
  for (const path of ['/p/clx0someperson', '/auth/reset/token', '/apply/clx0mentor', '//evil.example/x', 'https://x.example/', 'pricing', '', null, 5]) {
    assert.equal(publicEntryPath(path), null, String(path));
  }
});
