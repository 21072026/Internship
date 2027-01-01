import { test, expect } from '@playwright/test';
import { isPastEnd, pastEndWhere } from '../src/lib/runningProject';
import { isKeyEnding, keyEndingWhere } from '../src/lib/integrationsWaiting';

const now = new Date('2036-05-10T15:00:00Z');

test('a project is past its end from the day after its last day', { tag: '@smoke' }, () => {
  const ends = (endDate: string | null, status: 'ACTIVE' | 'DRAFT' | 'COMPLETED' = 'ACTIVE') => isPastEnd({ status, endDate }, now);
  expect(ends('2036-05-10T00:00:00Z')).toBe(false);
  expect(ends('2036-05-09T00:00:00Z')).toBe(true);
  expect(ends(null)).toBe(false);
  expect(ends('2036-05-01T00:00:00Z', 'DRAFT')).toBe(false);
  expect(ends('2036-05-01T00:00:00Z', 'COMPLETED')).toBe(false);
  expect(pastEndWhere(now).endDate.lt.toISOString()).toBe('2036-05-10T00:00:00.000Z');
});

test('an API key is pointed out while it is in use and has two weeks left', { tag: '@smoke' }, () => {
  const key = { expiresAt: '2036-05-20T23:59:59Z', revokedAt: null, lastUsedAt: '2036-05-09T00:00:00Z' };
  expect(isKeyEnding(key, now)).toBe(true);
  expect(isKeyEnding({ ...key, expiresAt: '2036-05-25T00:00:00Z' }, now)).toBe(false);
  expect(isKeyEnding({ ...key, expiresAt: '2036-05-10T14:00:00Z' }, now)).toBe(false);
  expect(isKeyEnding({ ...key, expiresAt: null }, now)).toBe(false);
  expect(isKeyEnding({ ...key, lastUsedAt: null }, now)).toBe(false);
  expect(isKeyEnding({ ...key, lastUsedAt: '2036-03-01T00:00:00Z' }, now)).toBe(false);
  expect(isKeyEnding({ ...key, revokedAt: '2036-05-09T00:00:00Z' }, now)).toBe(false);
  expect(keyEndingWhere(now).expiresAt.lte.toISOString()).toBe('2036-05-24T15:00:00.000Z');
});
