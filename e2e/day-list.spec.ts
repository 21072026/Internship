import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { publicHolidays } from '@/lib/publicHolidays';

// Closed days, holiday calendars and reminder times are chosen on the screen;
// what is stored stays the same text as before.

const PASSWORD = 'DayListPass123!';
const email = uniqueEmail('day-list');
let orgId: string;

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: 'Day list org', slug: `day-list-${Date.now()}` } })).id;
  await seedUser(email, PASSWORD, 'ADMIN', 'Day List Admin', orgId);
});

test.afterAll(async () => {
  await prisma.setting.deleteMany({ where: { orgId } });
  await prisma.holidayCalendar.deleteMany({ where: { orgId } });
  await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: orgId } });
  await prisma.$disconnect();
});

const stored = async (key: string) => (await prisma.setting.findFirst({ where: { orgId, key } }))?.value;

test('closed days and reminder times are pressed, not typed', async ({ page }) => {
  await signInAndSettle(page, email, PASSWORD, '/admin');
  await gotoSettled(page, '/admin/settings?tab=notifications');
  const leads = page.getByTestId('meeting-reminder-leads');
  await expect(leads.getByRole('button', { name: '1 day' })).toHaveAttribute('aria-pressed', 'false');
  await leads.getByRole('button', { name: '30 minutes' }).click();
  await leads.getByRole('button', { name: '1 day' }).click();

  const days = page.getByTestId('notification-blackout-dates');
  await page.getByTestId('notification-blackout-dates-from').fill('2036-12-24');
  await page.getByTestId('notification-blackout-dates-to').fill('2036-12-27');
  await page.getByTestId('notification-blackout-dates-add').click();
  await expect(days.getByRole('listitem')).toHaveCount(4);
  await days.getByRole('button', { name: /^Remove: .*25/ }).click();
  await expect(days.getByRole('listitem')).toHaveCount(3);

  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => stored('notificationBlackoutDates')).toBe('2036-12-24, 2036-12-26, 2036-12-27');
  expect(await stored('meetingReminderLeadsMinutes')).toBe('1440, 30');
});

test('a holiday calendar is filled with the public holidays of a state', async ({ page }) => {
  await signInAndSettle(page, email, PASSWORD, '/admin');
  await gotoSettled(page, '/admin/settings?tab=pipeline');
  const card = page.getByTestId('holiday-calendar-new');
  await card.getByLabel('New calendar').fill('Bavaria');
  await page.getByTestId('holiday-days-new-region').selectOption('DE-BY');
  await page.getByTestId('holiday-days-new-fill').click();
  const expected = publicHolidays('DE-BY', new Date().getFullYear());
  await expect(card.getByRole('listitem')).toHaveCount(expected.length);
  await expect(card).toContainText('Fronleichnam');
  // A bridge day of their own.
  await page.getByTestId('holiday-days-new-from').fill('2036-05-02');
  await page.getByTestId('holiday-days-new-name').fill('Bridge day');
  await page.getByTestId('holiday-days-new-name').press('Enter');
  await expect(card.getByRole('listitem')).toHaveCount(expected.length + 1);
  await card.getByRole('button', { name: 'Add calendar' }).click();
  await expect.poll(async () => (await prisma.holiday.findMany({ where: { calendar: { orgId, name: 'Bavaria' } }, orderBy: { date: 'asc' }, select: { date: true, label: true } })).map((h) => ({ date: h.date.toISOString().slice(0, 10), label: h.label }))).toEqual([...expected, { date: '2036-05-02', label: 'Bridge day' }]);
});
