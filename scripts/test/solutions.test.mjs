import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SOLUTIONS, SOLUTION_LABELS, findSolution, solutionPath } from '../../src/lib/solutions.ts';
import { locales } from '../../src/i18n/config.ts';

// The solution pages keep their copy outside the dictionaries, so
// `npm run check:i18n` does not see it: parity and length are checked here.

const LANGS = [...locales];

test('every solution speaks every language, with the same shape', () => {
  for (const s of SOLUTIONS) {
    assert.deepEqual(Object.keys(s.copy).sort(), [...LANGS].sort(), s.slug);
    const shape = (c) => [c.points.length, c.steps.length, c.faq.length];
    for (const l of LANGS) assert.deepEqual(shape(s.copy[l]), shape(s.copy.en), `${s.slug} ${l}`);
  }
  assert.deepEqual(Object.keys(SOLUTION_LABELS).sort(), [...LANGS].sort());
});

test('titles and snippets fit a search result', () => {
  for (const s of SOLUTIONS) {
    for (const l of LANGS) {
      const c = s.copy[l];
      assert.ok(c.metaTitle.length <= 60, `${s.slug} ${l}: title is ${c.metaTitle.length} characters`);
      assert.ok(c.metaDescription.length <= 160, `${s.slug} ${l}: description is ${c.metaDescription.length} characters`);
    }
  }
});

test('no text is empty, and only known figures are left to fill in', () => {
  const strings = (v) => (typeof v === 'string' ? [v] : Object.values(v).flatMap(strings));
  for (const s of SOLUTIONS) {
    for (const text of strings(s.copy)) {
      assert.ok(text.trim().length > 0, s.slug);
      for (const [, key] of text.matchAll(/\{([^}]*)\}/g)) {
        assert.ok(['pairs', 'admins', 'discount'].includes(key), `${s.slug}: {${key}}`);
      }
    }
  }
});

test('a slug exists in its own product only', () => {
  for (const s of SOLUTIONS) {
    const other = s.product === 'marketing' ? 'internship' : 'marketing';
    assert.equal(findSolution(s.slug, s.product), s);
    assert.equal(findSolution(s.slug, other), null);
  }
  assert.equal(findSolution('nope', 'internship'), null);
  assert.equal(solutionPath('x'), '/solutions/x');
});

// PUBLIC_ROUTES is read as text: it feeds the sitemap, llms.txt and the
// language addresses, and names each page by hand (see solutions.ts).
test('PUBLIC_ROUTES lists exactly these pages, each for its own product', () => {
  const src = readFileSync(new URL('../../src/lib/publicRoutes.ts', import.meta.url), 'utf8');
  const listed = [...src.matchAll(/path: '(\/solutions\/[^']+)'.*needs: '([^']+)'/g)].map((m) => `${m[1]} ${m[2]}`);
  const expected = SOLUTIONS.map((s) => `${solutionPath(s.slug)} ${s.product === 'marketing' ? 'marketing-vertical' : 'default-vertical'}`);
  assert.deepEqual(listed.sort(), expected.sort());
});
