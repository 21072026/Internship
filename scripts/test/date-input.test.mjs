// What a date field of a request body may hold, and the page an address names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateText, dayText, isPlausibleDate } from '../../src/lib/dateInput.ts';
import { isDay, pageNumber } from '../../src/lib/listUrlState.ts';
import { boardPageParams } from '../../src/lib/boardPage.ts';

test('a mistyped year and a day that does not exist are refused', () => {
  for (const ok of ['2026-05-01', '1900-01-01', '9999-12-31', '2026-05-01T10:00:00.000Z', '2026-05-01T10:00']) assert.equal(isPlausibleDate(ok), true, ok);
  for (const bad of ['20266-05-01', '0026-05-01', '2026-13-45', '2026-02-31', 'abc', '']) assert.equal(isPlausibleDate(bad), false, bad);
});

test('a cleared field passes, a calendar day takes nothing but a day', () => {
  assert.equal(dateText.safeParse('').success, true);
  assert.equal(dateText.safeParse('20266-05-01').success, false);
  assert.equal(dayText.safeParse('2026-05-01').success, true);
  assert.equal(dayText.safeParse('2026-05-01T10:00').success, false);
  assert.equal(dayText.safeParse('2026-13-45').success, false);
});

test('a page number is never an offset the database refuses', () => {
  assert.equal(pageNumber(null), 1);
  assert.equal(pageNumber('abc'), 1);
  assert.equal(pageNumber('-3'), 1);
  assert.equal(pageNumber('4'), 4);
  assert.equal(pageNumber('99999999999999999999'), 100_000);
  assert.equal(boardPageParams(new URLSearchParams('stage=HIRED_660&page=99999999999999999999')).page, 100_000);
  assert.equal(isDay('2026-13-45'), false);
});
