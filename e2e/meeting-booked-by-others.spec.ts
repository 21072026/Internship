import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// #4283 — an admin books on a mentor's pair, then deletes the meeting: the
// mentor hears about both, once, in the app and without an extra mail.

const PW = 'BookedByOthers1!';

test.afterAll(async () => { await prisma.$disconnect(); });

test('the mentor is told once per booking somebody else makes, and when it is deleted', async ({ page }) => {
  const adminEmail = uniqueEmail('booked-admin');
  const mentorEmail = uniqueEmail('booked-mentor');
  const emails = [uniqueEmail('booked-m1'), uniqueEmail('booked-m2')];
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Booking Admin');
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'Booked Mentor');
  const relations = [];
  for (const [i, email] of emails.entries()) {
    const mentee = await seedUser(email, PW, 'MENTEE', `Booked Mentee ${i + 1}`);
    relations.push(await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } }));
  }
  const relationIds = relations.map((r) => r.id);
  const bell = (type: string) => prisma.notification.findMany({ where: { userId: mentor.id, type } });
  try {
    await signInAsFreshUser(page, adminEmail, PW, '/admin');
    const res = await page.request.post('/api/meetings', {
      data: { relationIds, title: 'Kickoff', scheduledAt: new Date(Date.now() + 6 * 86_400_000).toISOString(), force: true },
    });
    expect(res.ok()).toBe(true);
    expect((await res.json()).created).toBe(2);

    const booked = await bell('meeting.scheduled');
    expect(booked).toHaveLength(1);
    expect((booked[0].params as { title: string }).title).toMatch(/^Kickoff \(Booked Mentee [12], Booked Mentee [12]\)$/);
    expect(await prisma.emailLog.count({ where: { to: mentorEmail } })).toBe(0);

    const row = await prisma.meeting.findFirstOrThrow({ where: { relationId: relationIds[0] } });
    expect((await page.request.delete(`/api/meetings/${row.id}`)).ok()).toBe(true);
    expect(await bell('meeting.cancelled')).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: relations[0].menteeId, type: 'meeting.cancelled' } })).toBe(1);
    expect(await prisma.emailLog.count({ where: { to: { in: [mentorEmail, ...emails] }, subject: { startsWith: 'Cancelled:' } } })).toBe(0);
  } finally {
    await prisma.meeting.deleteMany({ where: { relationId: { in: relationIds } } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: { in: relationIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: admin.id } });
    for (const e of [...emails, mentorEmail, adminEmail]) await cleanupByEmail(e);
  }
});
