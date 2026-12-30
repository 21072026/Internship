// A typed deadline names a day, and that whole day is still in time. No Next, no DB.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { startOfUtcDay } = await import('../../src/lib/calendarDay.ts');
const { isStageOverdue } = await import('../../src/lib/stageClock.ts');

// What <input type="date"> stores.
const typed = new Date('2027-02-15T00:00:00.000Z');
const overdueAt = (iso) => isStageOverdue({ stageDeadline: typed, pipelineStatus: 'INTERVIEW_PENDING_250' }, null, Date.parse(iso));

test('startOfUtcDay is the midnight the day starts with', () => {
  assert.deepEqual(startOfUtcDay(new Date('2027-02-15T23:59:59.999Z')), typed);
  assert.deepEqual(startOfUtcDay(typed.getTime()), typed);
});

test('a stage deadline is not overdue on its own day, and is on the next', () => {
  assert.equal(overdueAt('2027-02-14T12:00:00Z'), false);
  assert.equal(overdueAt('2027-02-15T00:00:01Z'), false);
  assert.equal(overdueAt('2027-02-15T23:59:00Z'), false);
  assert.equal(overdueAt('2027-02-16T00:00:00Z'), true);
});
