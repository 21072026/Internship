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
    const ancient = await make('Ancient call', day(-200));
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
    // What is long over is counted, and comes when asked for.
    await expect(past.locator('summary')).toContainText('(3)');
    await expect(page.locator(`#meeting-${ancient.id}`)).toHaveCount(0);
    await page.getByTestId('meetings-older').click();
    await expect(page.locator(`#meeting-${ancient.id}`)).toBeVisible();
    await expect(page.getByTestId('meetings-older')).toHaveCount(0);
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
    expect(await prisma.meeting.count({ where: { relationId: rel.id } })).toBe(5);
  } finally {
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await prisma.auditLog.deleteMany({ where: { actorId: mentor.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});

test('an admin finds a person to invite and a meeting by its mentor', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Meeting Search ${stamp}`, slug: `mtg-search-${stamp}` } });
  const emails = ['admin', 'ada', 'ben'].map((n) => uniqueEmail(`msearch-${n}`));
  try {
    await seedUser(emails[0], PW, 'ADMIN', 'Search Admin', org.id);
    const ada = await seedUser(emails[1], PW, 'MENTOR', 'Ada Mentor', org.id);
    const ben = await seedUser(emails[2], PW, 'MENTOR', 'Ben Mentor', org.id);
    for (let i = 0; i < 10; i++) {
      const mentee = await prisma.user.create({ data: { orgId: org.id, email: `msearch${i}-${stamp}@acme.example`, fullName: `Invitee ${String.fromCharCode(65 + i)}`, password: 'x', role: 'MENTEE' } });
      const rel = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: i === 0 ? ben.id : ada.id, menteeId: mentee.id } });
      await prisma.meeting.create({ data: { relationId: rel.id, title: `Call ${i}`, scheduledAt: new Date(Date.UTC(2036, 4, 1 + i, 10)), createdById: ada.id, rsvpToken: randomUUID() } });
    }
    await signInAndSettle(page, emails[0], PW, '/admin');
    await gotoSettled(page, '/admin/meetings');

    // Ticked, then searched for somebody else: both stay in sight, and "all" means the ones found.
    await page.getByLabel('Invitee C').check();
    await page.getByTestId('meetings-invitee-search').fill('ben mentor');
    await expect(page.getByLabel('Invitee A')).toBeVisible();
    await expect(page.getByLabel('Invitee C')).toBeChecked();
    await expect(page.getByLabel('Invitee D')).toHaveCount(0);
    await page.getByLabel('Select all (1)').check();
    await expect(page.getByText('Schedule a meeting (2)')).toBeVisible();

    const open = page.getByTestId('meetings-open').locator('[id^="meeting-"]');
    await expect(open).toHaveCount(10);
    await expect(open.first()).toContainText('Ben Mentor');
    await page.getByTestId('meetings-search').fill('ben mentor');
    await expect(open).toHaveCount(1);
    await expect(page).toHaveURL(/search=ben/);
    // A search also reaches the ones that are long over.
    await prisma.meeting.updateMany({ where: { title: 'Call 9', relation: { orgId: org.id } }, data: { scheduledAt: new Date(Date.now() - 300 * DAY) } });
    await gotoSettled(page, '/admin/meetings');
    await expect(open).toHaveCount(9);
    await page.getByTestId('meetings-search').fill('call 9');
    await expect(page.getByTestId('meetings-past')).toContainText('Invitee J');
    await page.getByTestId('meetings-search').fill('nobody at all');
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();
  } finally {
    await prisma.meeting.deleteMany({ where: { relation: { orgId: org.id } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.user.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
