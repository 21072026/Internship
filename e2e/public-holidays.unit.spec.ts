import { test, expect } from '@playwright/test';
import { daysBetween, easterSunday, HOLIDAY_REGIONS, mergeDays, publicHolidays } from '@/lib/publicHolidays';

test('Easter and the days that hang on it', { tag: '@smoke' }, async () => {
  const easter = (year: number) => new Date(easterSunday(year)).toISOString().slice(0, 10);
  expect([2024, 2025, 2026, 2027, 2038].map(easter)).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']);
  const bavaria = publicHolidays('DE-BY', 2027).map((h) => h.date);
  expect(bavaria).toEqual(['2027-01-01', '2027-01-06', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-05-27', '2027-10-03', '2027-11-01', '2027-12-25', '2027-12-26']);
  expect(publicHolidays('DE', 2027)).toHaveLength(9);
  // The Wednesday before 23 November, in Saxony alone.
  for (const [year, day] of [[2023, '2023-11-22'], [2024, '2024-11-20'], [2026, '2026-11-18'], [2027, '2027-11-17']] as const) {
    expect(publicHolidays('DE-SN', year).find((h) => h.label === 'Buß- und Bettag')?.date).toBe(day);
  }
  for (const r of HOLIDAY_REGIONS) expect(publicHolidays(r.code, 2027).length).toBeGreaterThan(6);
});

test('a range is every day of it, and a day is listed once under the name it had', { tag: '@smoke' }, async () => {
  expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  expect(daysBetween('2026-12-30', '')).toEqual(['2026-12-30']);
  expect(daysBetween('2026-12-30', '2026-12-01')).toEqual(['2026-12-30']);
  expect(daysBetween('', '2026-12-01')).toEqual([]);
  expect(daysBetween('2026-01-01', '2030-01-01')).toHaveLength(62);
  expect(mergeDays([{ date: '2027-01-01', label: 'Closed' }], [{ date: '2027-01-01', label: 'Neujahr' }, { date: '2026-12-25', label: 'x' }])).toEqual([
    { date: '2026-12-25', label: 'x' },
    { date: '2027-01-01', label: 'Closed' },
  ]);
});
