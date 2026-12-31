// A public page that only the sitemap knows is one no visitor finds: the ROI
// calculator was that for months. Every fixed page needs a link in some other
// file; the pages of a collection are listed by their index from the same data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const COLLECTIONS = ['/solutions/', '/templates/', '/career-tips/'];
const routes = [...readFileSync('src/lib/publicRoutes.ts', 'utf8').matchAll(/^\s*\{ path: '([^']+)'/gm)].map((m) => m[1]);
const files = readdirSync('src', { recursive: true })
  .map((f) => join('src', String(f)))
  .filter((f) => /\.tsx?$/.test(f) && f !== 'src/lib/publicRoutes.ts' && !f.startsWith('src/i18n/'))
  .map((f) => [f, readFileSync(f, 'utf8')]);

test('every public page is linked from another page', () => {
  assert.ok(routes.length > 40, 'the route list was not read');
  const orphans = routes
    .filter((path) => path !== '/' && !COLLECTIONS.some((c) => path.startsWith(c)))
    .filter((path) => {
      const link = new RegExp(`(href\\s*[=:]\\s*\\{?|localizeHref\\()['"\`]${path}['"\`?#]`);
      return !files.some(([file, text]) => file !== `src/app${path}/page.tsx` && link.test(text));
    });
  assert.deepEqual(orphans, []);
});
