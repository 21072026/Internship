import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { optionalPart } from '../src/lib/optionalPart';

test('a part that cannot be read is left out, and the page goes on', async () => {
  expect(await optionalPart('x', async () => [1], [])).toEqual([1]);
  expect(await optionalPart('x', async (): Promise<number[]> => { throw new Error('database is away'); }, [])).toEqual([]);
  // A loader that throws before it returns a promise must not get past it either.
  expect(await optionalPart('x', () => { throw new Error('at once'); }, 0)).toBe(0);
});

test('the front page reads its numbers and stories as parts it can do without', () => {
  const page = readFileSync('src/app/page.tsx', 'utf8');
  expect(page).toMatch(/optionalPart\('stories', \(\) => listPublishedStories\(/);
  expect(page).toMatch(/optionalPart\('stats', getPublicStats,/);
  expect(page).not.toMatch(/await (listPublishedStories|getPublicStats)\(/);
});
