import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { readFeedSchedule, writeFeedSchedule, weekdayName } = await import('../../src/lib/feedSchedule.ts');
const { isValidCron } = await import('../../src/lib/rosterFeed.ts');

test('every choice writes an expression the server accepts, and reads back as itself', () => {
  for (const s of [
    { cadence: 'hourly', time: '03:00', weekday: 1 },
    { cadence: 'daily', time: '00:05', weekday: 1 },
    { cadence: 'daily', time: '23:59', weekday: 1 },
    ...[0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ cadence: 'weekly', time: '06:30', weekday })),
  ]) {
    const cron = writeFeedSchedule(s);
    assert.ok(isValidCron(cron), cron);
    assert.deepEqual(readFeedSchedule(cron), s);
  }
  assert.equal(writeFeedSchedule(readFeedSchedule('')), '');
  assert.equal(readFeedSchedule(null).cadence, 'manual');
});

test('an expression that is none of the choices stays custom', () => {
  for (const cron of ['*/15 * * * *', '30 * * * *', '0 3 1 * *', '0 3 * * 1-5', '0 3,15 * * *', '0 25 * * *', '61 3 * * *', 'nonsense']) {
    assert.equal(readFeedSchedule(cron).cadence, 'custom', cron);
  }
  assert.equal(writeFeedSchedule(readFeedSchedule('*/15 * * * *')), null);
});

test('cron counts Sunday as 0 and as 7', () => {
  assert.equal(readFeedSchedule('0 3 * * 7').weekday, 0);
  assert.equal(weekdayName(0, 'en'), 'Sunday');
  assert.equal(weekdayName(1, 'de'), 'Montag');
});
