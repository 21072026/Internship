import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./ts-extensionless-resolve.mjs', import.meta.url);

const { scopeAllowsFreeBusy, scopeAllowsGraphBusy } = await import('../../src/lib/calendarFreeBusy.ts');
const { graphBusyWindows } = await import('../../src/lib/calendar/microsoftEvent.ts');

test('only a grant that includes a free/busy-capable scope is asked for busy hours', () => {
  assert.equal(scopeAllowsFreeBusy('https://www.googleapis.com/auth/calendar.events openid email'), false);
  assert.equal(scopeAllowsFreeBusy('https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy'), true);
  assert.equal(scopeAllowsFreeBusy('https://www.googleapis.com/auth/calendar.readonly'), true);
  assert.equal(scopeAllowsFreeBusy('https://www.googleapis.com/auth/calendar'), true);
  // A prefix is not a grant.
  assert.equal(scopeAllowsFreeBusy('https://www.googleapis.com/auth/calendar.freebusyx'), false);
  assert.equal(scopeAllowsFreeBusy(''), false);
  assert.equal(scopeAllowsFreeBusy(null), false);
});

test('a Microsoft grant is read bare or as a Graph URL', () => {
  assert.equal(scopeAllowsGraphBusy('offline_access User.Read Calendars.ReadWrite'), true);
  assert.equal(scopeAllowsGraphBusy('https://graph.microsoft.com/Calendars.ReadWrite'), true);
  assert.equal(scopeAllowsGraphBusy('offline_access User.Read'), false);
  assert.equal(scopeAllowsGraphBusy('Calendars.ReadWriteX'), false);
  assert.equal(scopeAllowsGraphBusy(null), false);
});

test('only busy and out-of-office events hold an hour, and only start and end survive', () => {
  const at = (h) => ({ dateTime: `2026-10-06T${h}:00:00.0000000`, timeZone: 'UTC' });
  const event = (showAs, more = {}) => ({ subject: 'Private', showAs, start: at('09'), end: at('10'), ...more });
  assert.deepEqual(graphBusyWindows([event('busy')]), [{ start: new Date('2026-10-06T09:00Z'), end: new Date('2026-10-06T10:00Z'), title: '' }]);
  assert.equal(graphBusyWindows([event('oof')]).length, 1);
  for (const showAs of ['free', 'tentative', 'workingElsewhere', 'unknown', undefined]) assert.deepEqual(graphBusyWindows([event(showAs)]), []);
  assert.deepEqual(graphBusyWindows([event('busy', { isCancelled: true })]), []);
  assert.deepEqual(graphBusyWindows([event('busy', { end: at('09') }), event('busy', { start: {} }), null]), []);
  assert.deepEqual(graphBusyWindows(undefined), []);
});
