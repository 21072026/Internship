import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

// `.delete(…).catch(() => null)` answers "deleted" for a row the database kept.
// deleteMany() is quiet about a row that is already gone and throws on a refusal.
test('no route swallows a refused delete', () => {
  const found = globSync('src/app/api/**/route.ts').filter((file) =>
    /prisma\.\w+\s*\.delete\([^;]*?\)\s*\.catch\(/.test(readFileSync(file, 'utf8')),
  );
  assert.deepEqual(found, [], 'use deleteMany() and let the refusal through');
});
