import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

// An AuditLog row without an orgId reaches no tenant's audit stream
// (docs/audit-stream.md): every create passes one, null included.
test('every audit row names its organization', () => {
  const missing = [];
  for (const file of globSync('src/**/*.{ts,tsx}')) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/auditLog\s*\.create(?:Many)?\(/g)) {
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth > 0 && end < source.length) {
        if (source[end] === '(') depth += 1;
        if (source[end] === ')') depth -= 1;
        end += 1;
      }
      if (!source.slice(match.index, end).includes('orgId')) {
        missing.push(`${file}:${source.slice(0, match.index).split('\n').length}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
