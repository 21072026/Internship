import { test, expect } from '@playwright/test';
import { mentorHours, withoutHours } from '../src/lib/mentorHours';

const at = new Date('2036-03-10T12:00:00Z');
const d = (day: string) => new Date(`${day}T00:00:00Z`);
const of = (slots: { startTime: string; endTime: string; date: Date | null }[], away: [string, string][] = []) =>
  mentorHours({ timezone: 'Europe/Berlin', availabilitySlots: slots, availabilityExceptions: away.map(([a, b]) => ({ startDate: d(a), endDate: d(b) })) }, at);

test('a mentor’s hours: the weekly sum, a live single date, and being away today', { tag: '@smoke' }, () => {
  const weekly = of([{ startTime: '09:00', endTime: '10:30', date: null }, { startTime: '14:00', endTime: '15:00', date: null }]);
  expect(weekly).toEqual({ weeklyMinutes: 150, dated: false, awayUntil: null });
  expect(withoutHours(weekly)).toBe(false);
  // A single date counts until it is over, and never into the week.
  expect(of([{ startTime: '09:00', endTime: '10:00', date: d('2036-03-10') }])).toEqual({ weeklyMinutes: 0, dated: true, awayUntil: null });
  expect(withoutHours(of([{ startTime: '09:00', endTime: '10:00', date: d('2036-03-09') }]))).toBe(true);
  // Away: only today's, and the last day of overlapping ones.
  expect(of([], [['2036-03-01', '2036-03-10'], ['2036-03-09', '2036-03-20'], ['2036-04-01', '2036-04-02']]).awayUntil).toBe('2036-03-20');
  expect(of([], [['2036-03-11', '2036-03-12']]).awayUntil).toBeNull();
});
