import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidPastOrTodayDate, isValidPhone } from '../../src/lib/profileFieldRule.ts';

test('a phone number has 7 to 15 digits and only phone punctuation', () => {
  for (const ok of ['+49 151 2345678', '(030) 123-4567', '1234567', '030/1234567', '0176.1234567', '123456789012345']) assert.equal(isValidPhone(ok), true, ok);
  for (const bad of ['123456', '1234567890123456', '+49 151 CALL-ME']) assert.equal(isValidPhone(bad), false, bad);
});

test('a birth date is a real calendar day, today or earlier', () => {
  const today = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  for (const ok of ['1999-12-31', '2000-02-29', iso(today)]) assert.equal(isValidPastOrTodayDate(ok), true, ok);
  for (const bad of ['1999-02-29', '1999-13-01', '31.12.1999', iso(new Date(today.getTime() + 2 * 86_400_000))]) assert.equal(isValidPastOrTodayDate(bad), false, bad);
});
