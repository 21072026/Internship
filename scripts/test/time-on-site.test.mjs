import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { formatDuration } = await import('../../src/lib/activityReport.ts');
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
