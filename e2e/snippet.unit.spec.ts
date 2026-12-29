import { test, expect } from '@playwright/test';
import { snippet } from '../src/lib/snippet';

test('a record’s own text becomes one line, cut at a word', () => {
  expect(snippet('We make glass.\nAnd   robots.')).toBe('We make glass. And robots.');
  const long = snippet('lorem ipsum, '.repeat(40))!;
  expect(long.length).toBeLessThanOrEqual(160);
  expect(long).toMatch(/(lorem|ipsum)…$/);
  expect(snippet('x'.repeat(300))).toHaveLength(160);
  for (const empty of [null, undefined, '', '  \n ']) expect(snippet(empty)).toBeNull();
});
