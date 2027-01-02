import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { delayText, formatDuration, splitDelay } = await import('../../src/lib/durationText.ts');
const { menuPathOf } = await import('../../src/lib/navLinks.ts');

test('time on site uses the units of the reader', () => {
  assert.equal(formatDuration(0, 'en'), '0 min');
  assert.match(formatDuration(3600 + 23 * 60, 'tr'), /^1 sa\.? 23 dk\.?$/);
  assert.match(formatDuration(300, 'de'), /^5 Min\.$/);
});

test('a rounded-up minute carries over into the hour', () => {
  assert.equal(formatDuration(2 * 3600 - 20, 'en'), '2 hr 0 min');
  assert.equal(formatDuration(3600 - 20, 'en'), '1 hr 0 min');
});

test('the plan request queue lights up the row it is opened from', () => {
  assert.equal(menuPathOf('/admin/plan-requests'), '/admin/organizations');
  assert.equal(menuPathOf('/admin/health'), '/admin/health');
});

test('a stored number of minutes reads in the largest unit that fits it', () => {
  assert.deepEqual(splitDelay(0), { count: 0, unit: 'minute' });
  assert.deepEqual(splitDelay(90), { count: 90, unit: 'minute' });
  assert.deepEqual(splitDelay(120), { count: 2, unit: 'hour' });
  assert.deepEqual(splitDelay(4320), { count: 3, unit: 'day' });
  assert.equal(delayText(4320, 'en'), '3 days');
  assert.equal(delayText(60, 'de'), '1 Stunde');
  assert.equal(delayText(1440, 'tr'), '1 gün');
});
