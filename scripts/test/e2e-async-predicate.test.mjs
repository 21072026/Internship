// `page.waitForFunction(async () => …)` does not wait: the predicate returns a
// promise, a promise is truthy, and the call resolves on the first poll. That is
// what made sw-cache-scoping fail in 6 of 40 scheduled runs (#4311). Await the
// thing itself with `page.evaluate(async () => …)`, or poll with `expect.poll`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ASYNC_PREDICATE = /\.waitForFunction\(\s*async\b/;

test('the pattern finds an async predicate, on the same line or the next', () => {
  assert.match('await page.waitForFunction(async () => ready())', ASYNC_PREDICATE);
  assert.match('await page.waitForFunction(\n  async () => ready(),\n)', ASYNC_PREDICATE);
  assert.doesNotMatch('await page.waitForFunction(() => window.ready)', ASYNC_PREDICATE);
});

test('no spec waits on an async predicate', () => {
  const root = join(import.meta.dirname, '../../e2e');
  const found = readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith('.ts'))
    .filter((f) => ASYNC_PREDICATE.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(found, []);
});
