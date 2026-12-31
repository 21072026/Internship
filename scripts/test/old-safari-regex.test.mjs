// Safari before 16.4 (an iPhone on iOS 15 or 16.0–16.3) throws on a regular
// expression with a lookbehind. In a module the first bundle loads, that is not
// one broken feature: the bundle dies and every page is blank. It shipped once
// (src/lib/feedbackContext.ts, through the root layout) and no test saw it,
// because every browser we test with reads a lookbehind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');

// Server only: a browser never loads these. Add a file only when that is true of it.
const SERVER_ONLY = new Set([
  'src/lib/crmBccRule.ts',
  'src/lib/safeguarding.ts',
  'src/lib/ai/openTextRules.ts',
  'src/lib/ai/redact.ts',
]);

const LOOKBEHIND = /\(\?<[!=]/;

function sources(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const withLookbehind = sources('src').filter((path) => LOOKBEHIND.test(readFileSync(join(root, path), 'utf8')));

test('no regular expression a browser may load looks behind', () => {
  assert.deepEqual(withLookbehind.filter((path) => !SERVER_ONLY.has(path)), []);
});

test('the server-only list names no file that has none any more', () => {
  assert.deepEqual([...SERVER_ONLY].filter((path) => !withLookbehind.includes(path)), []);
});

test('no client component imports one of the server-only files', () => {
  const names = [...SERVER_ONLY].map((path) => path.replace(/^src\//, '@/').replace(/\.ts$/, ''));
  const wrong = sources('src').filter((path) => {
    const text = readFileSync(join(root, path), 'utf8');
    return /^['"]use client['"]/.test(text) && names.some((name) => new RegExp(`from ['"]${name}['"]`).test(text));
  });
  assert.deepEqual(wrong, []);
});
