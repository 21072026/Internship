import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { formatPercent, formatRate, formatScore } from '../../src/lib/money.ts';

const NBSP = '\u00a0';

test('a percentage is written the way the reader writes it', () => {
  assert.equal(formatRate(45, 'en'), '45%');
  assert.equal(formatRate(45, 'tr'), '%45');
  assert.equal(formatRate(45, 'de'), `45${NBSP}%`);
  assert.equal(formatRate(12.5, 'tr'), '%12,5');
  assert.equal(formatRate(-20, 'tr'), '-%20');
  assert.equal(formatRate(99.95, 'de', 2), `99,95${NBSP}%`);
  assert.equal(formatPercent(0.456, 'de'), `46${NBSP}%`);
});

test('a score keeps one decimal in the reader\'s notation', () => {
  assert.equal(formatScore(4, 'en'), '4.0');
  assert.equal(formatScore(3.46, 'de'), '3,5');
});

const root = process.cwd();
const screens = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'api' ? [] : screens(path);
    return e.name.endsWith('.tsx') ? [path] : [];
  });

// `{rate}%` is the English form for everybody: use `useNumberFormat()`. A CSS
// length (`width: `${pct}%``) is not text and stays.
test('no screen appends a percent sign by hand', () => {
  const hits = [];
  for (const file of [join(root, 'src/app'), join(root, 'src/components')].flatMap(screens)) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/style=\{|width:|height:|left:|top:/.test(line)) return;
      if (/\} ?%`|>\{[^{}]+\} ?%</.test(line)) hits.push(`${relative(root, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, []);
});
