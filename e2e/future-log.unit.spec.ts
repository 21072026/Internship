import { test, expect } from '@playwright/test';
import { isFutureLog, latestLogDate } from '@/lib/futureLogRule';

test('a log may be later today or tomorrow somewhere, never further ahead (#4193)', { tag: '@smoke' }, () => {
  const now = Date.parse('2026-12-22T11:00:00Z');
  expect(isFutureLog('2026-12-22', now)).toBe(false);
  expect(isFutureLog('2026-12-22T14:00:00.000Z', now)).toBe(false);
  expect(isFutureLog('2026-12-23', now)).toBe(false);
  expect(isFutureLog('2026-12-24', now)).toBe(true);
  expect(isFutureLog('2027-12-22', now)).toBe(true);
  expect(isFutureLog('2025-12-22T10:00:00Z', now)).toBe(false);
  expect(latestLogDate(now).toISOString()).toBe('2026-12-23T11:00:00.000Z');
});
