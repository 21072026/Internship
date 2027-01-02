// What the header's "New" menu and the command palette offer (src/lib/quickAdd.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { quickAddFor } = await import('../../src/lib/quickAdd.ts');
const ids = (tier, caps) => quickAddFor(tier, caps).map((e) => e.id);

test('each product has its own way in', () => {
  assert.deepEqual(ids('ORG_ADMIN', ['mentorship', 'placements']), ['invite', 'company', 'role', 'meeting', 'todo']);
  assert.deepEqual(ids('ORG_ADMIN', []), ['lead', 'invite', 'company', 'todo']);
});

test('a tier is offered only what it may write', () => {
  assert.deepEqual(ids('PROGRAM_ADMIN', ['mentorship', 'placements']), ['meeting', 'todo']);
  assert.deepEqual(ids('OBSERVER', ['mentorship', 'placements']), []);
});
