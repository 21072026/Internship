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

test('the SQL half of "overdue" leaves out exactly the stages whose clock stopped', async () => {
  const { overdueStageWhere, stageClockStopped, stoppedStageKeys } = await import('../../src/lib/stageClock.ts');
  const stages = [
    { key: 'A', label: 'A', isTerminal: false, isOffPath: false },
    { key: 'WON', label: 'Won', isTerminal: true, isOffPath: false },
    { key: 'LOST', label: 'Lost', isTerminal: false, isOffPath: true },
  ];
  const stopped = stoppedStageKeys(stages);
  for (const s of stages) assert.equal(stopped.includes(s.key), stageClockStopped(s.key, stages), s.key);
  assert.ok(stoppedStageKeys(null).includes('HIRED_660'));
  const where = overdueStageWhere(stages, Date.parse('2027-02-15T12:00:00Z'));
  assert.deepEqual(where.stageDeadline, { lt: typed });
  assert.equal(where.status, 'ACTIVE');
});

test('a sweep still writes about the last seven days, and not about older dates', async () => {
  const { lateNoticeSince } = await import('../../src/lib/calendarDay.ts');
  assert.deepEqual(lateNoticeSince(new Date('2027-02-15T09:00:00Z')), new Date('2027-02-08T00:00:00Z'));
});
