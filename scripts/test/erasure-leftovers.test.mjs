// The leftover counter (prisma/count-erasure-leftovers.mjs) runs in the image,
// which has no src/, so it carries its own copy of "which AI task needs which
// consent". This compares the copy, and holds it to reading only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONSENT_TASKS } from '../../prisma/count-erasure-leftovers.mjs';
import { AI_TASKS } from '../../src/lib/ai/tasks.ts';

test('the consent map is the task registry', () => {
  const fromRegistry = {};
  for (const [id, spec] of Object.entries(AI_TASKS)) if (spec.consent) (fromRegistry[spec.consent] ??= []).push(id);
  const sorted = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort()]).sort());
  assert.deepEqual(sorted(CONSENT_TASKS), sorted(fromRegistry));
});

test('it only reads', () => {
  const source = readFileSync(new URL('../../prisma/count-erasure-leftovers.mjs', import.meta.url), 'utf8');
  const calls = [...source.matchAll(/prisma\.\w+\.(\w+)\(/g)].map((m) => m[1]);
  assert.ok(calls.length > 20);
  assert.deepEqual([...new Set(calls)].sort(), ['count', 'findMany', 'findUnique']);
  assert.doesNotMatch(source, /\$(executeRaw|queryRaw|transaction)/);
});
