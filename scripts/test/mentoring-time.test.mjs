// Run: node --test --experimental-strip-types scripts/test/mentoring-time.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mentoringTime } from '../../src/lib/mentoringTimeRule.ts';

test('planned length adds up; a sitting with several mentees counts once per mentor', () => {
  const time = mentoringTime([
    { mentorId: 'a', kind: 'meeting', durationMinutes: 45, sitting: 'x' },
    { mentorId: 'a', kind: 'meeting', durationMinutes: 45, sitting: 'x' },
    { mentorId: 'b', kind: 'meeting', durationMinutes: 45, sitting: 'x' },
    { mentorId: 'a', kind: 'meeting', durationMinutes: null },
    { mentorId: 'a', kind: 'session', durationMinutes: 90 },
    { mentorId: 'a', kind: 'logged' },
  ]);
  assert.deepEqual(time.get('a'), { meetings: 2, sessions: 1, logged: 1, hours: 3.3 });
  assert.deepEqual(time.get('b'), { meetings: 1, sessions: 0, logged: 0, hours: 0.8 });
});

test('rounding happens once, at the end', () => {
  const ten = mentoringTime(Array.from({ length: 6 }, () => ({ mentorId: 'a', kind: 'meeting', durationMinutes: 5 })));
  assert.equal(ten.get('a').hours, 0.5);
});
