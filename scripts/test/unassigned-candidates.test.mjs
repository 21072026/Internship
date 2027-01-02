// "Unassigned" candidates (#1440) — the pure half. No Next, no DB.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { UNASSIGNED_FILTER, isUnassignedFilter, unassignedMenteeWhere } = await import('../../src/lib/unassignedCandidates.ts');
const { candidateSort, dueOrderBy, dueSort } = await import('../../src/lib/dueOrder.ts');

test('the filter value is reserved lower-case, never a stage key', () => {
  assert.equal(UNASSIGNED_FILTER, 'unassigned');
  assert.equal(isUnassignedFilter('unassigned'), true);
  assert.equal(isUnassignedFilter('APPLICATION_100'), false);
  assert.equal(isUnassignedFilter(''), false);
  assert.equal(isUnassignedFilter(null), false);
  assert.notEqual(UNASSIGNED_FILTER, UNASSIGNED_FILTER.toUpperCase());
});

test('unassigned means no ACTIVE relation — a finished one does not count', () => {
  assert.deepEqual(unassignedMenteeWhere(), {
    menteeRelations: {
      none: {
        OR: [
          { status: 'ACTIVE' },
          // A lost deal is not a lead waiting for an owner (#2847).
          { status: 'COMPLETED', lifecycleState: 'ENDED_EARLY', pipelineStatus: 'DEAL_LOST' },
        ],
      },
    },
  });
});

test('the unassigned queue reads oldest first; everything else newest first; ?sort= wins', () => {
  assert.equal(candidateSort(null, 'unassigned'), 'oldest');
  assert.equal(candidateSort(null, 'APPLICATION_100'), 'newest');
  assert.equal(candidateSort(null, null), 'newest');
  assert.equal(candidateSort('newest', 'unassigned'), 'newest');
  assert.equal(candidateSort('oldest', null), 'oldest');
  assert.equal(candidateSort('bogus', 'unassigned'), 'oldest');
});

test('a filter about a day reads by that day, unless another order is asked for', () => {
  for (const filter of ['follow-up-late', 'ending', 'trial-ending', 'notice-given', 'close-late']) {
    assert.equal(dueSort(null, filter), 'due', filter);
    assert.equal(candidateSort('name', filter), 'name', filter);
    assert.deepEqual(dueOrderBy(filter).at(-1), { id: 'asc' }, filter);
  }
  for (const filter of [null, '', 'quiet', 'no-follow-up', 'toString']) assert.equal(dueSort('due', filter), 'newest', String(filter));
});
