import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// #4284 — the list answers "what is next"; what is over or called off is a
// record below it, and "anyway" on a colliding move MOVES the meeting.

const PW = 'MeetingList123!';
const DAY = 86_400_000;

test.afterAll(async () => { await prisma.$disconnect(); });

test('coming meetings first, past and cancelled apart, and a forced move books nothing new', async ({ page }) => {
  const mentorEmail = uniqueEmail('list-mentor');
  const menteeEmail = uniqueEmail('list-mentee');
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'List Mentor');
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'List Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
  // Ten o'clock UTC on the day, so neither meeting sits on a day boundary.
  const day = (n: number) => new Date(`${new Date(Date.now() + n * DAY).toISOString().slice(0, 10)}T10:00:00Z`);
  const make = (title: string, scheduledAt: Date, over: object = {}) =>
    prisma.meeting.create({ data: { relationId: rel.id, title, scheduledAt, createdById: mentor.id, meetLink: 'https://meet.example.test/list', rsvpToken: randomUUID(), ...over } });
  try {
    const later = await make('Later call', day(9));
    const soon = await make('Soon call', day(3));
    const over = await make('Old call', day(-9));
    const off = await make('Called off call', day(5), { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'Public holiday' });

    await signInAndSettle(page, mentorEmail, PW, '/mentor');
    await gotoSettled(page, '/mentor/meetings');
    const open = page.getByTestId('meetings-open');
    await expect(open.locator('[id^="meeting-"]')).toHaveCount(2);
    await expect(open.locator('[id^="meeting-"]').first()).toHaveAttribute('id', `meeting-${soon.id}`);
    await expect(page.getByTestId('meetings-list-card')).toContainText('Meetings (2)');

    const past = page.getByTestId('meetings-past');
    await expect(page.locator(`#meeting-${over.id}`)).toBeHidden();
    await past.locator('summary').click();
    await expect(page.locator(`#meeting-${over.id}`)).toBeVisible();
    await expect(page.getByTestId(`meeting-cancelled-${off.id}`)).toBeVisible();
    await expect(page.locator(`#meeting-${off.id}`)).toContainText('Public holiday');
    // Nothing to join, move or cancel on a record.
    await expect(past.locator('[data-testid^="meeting-reschedule-"], [data-testid^="meeting-cancel-"]')).toHaveCount(0);
    await expect(past.getByRole('button', { name: 'Copy link' })).toHaveCount(0);

    // The field starts at the current time; onto the later call it collides.
    await page.getByTestId(`meeting-reschedule-${soon.id}`).click();
    const field = page.getByTestId(`meeting-move-at-${soon.id}`);
    await expect(field).not.toHaveValue('');
    await expect(page.getByTestId(`meeting-move-save-${soon.id}`)).toBeDisabled();
    const target = await page.evaluate((iso) => {
      const d = new Date(iso);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    }, later.scheduledAt!.toISOString());
    await field.fill(target);
    await page.getByTestId(`meeting-move-save-${soon.id}`).click();
    const form = page.getByTestId(`meeting-move-form-${soon.id}`);
    await expect(form.getByTestId('meeting-conflict')).toBeVisible();
    await form.getByRole('button', { name: 'Move anyway' }).click();
    await expect
      .poll(async () => (await prisma.meeting.findUniqueOrThrow({ where: { id: soon.id } })).scheduledAt?.toISOString())
      .toBe(later.scheduledAt!.toISOString());
    await expect(form).toHaveCount(0);
    expect(await prisma.meeting.count({ where: { relationId: rel.id } })).toBe(4);
  } finally {
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await prisma.auditLog.deleteMany({ where: { actorId: mentor.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});
