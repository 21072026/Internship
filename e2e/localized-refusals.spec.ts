import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAsFreshUser } from './helpers/auth';

// #4188: a refusal reaches the reader in their language, and a time that is
// over is said at the field (planning) or refused (asking).

test.afterAll(async () => {
  await prisma.$disconnect();
});

const local = (offsetMs: number) => {
  const d = new Date(Date.now() + offsetMs);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const DAY = 86_400_000;

test('a Turkish mentor reads refusals in Turkish and is warned about a past meeting time', async ({ page, baseURL }) => {
  const mentorEmail = uniqueEmail('loc-mentor');
  const menteeEmail = uniqueEmail('loc-mentee');
  const mentor = await seedUser(mentorEmail, 'Pass1234!', 'MENTOR', 'Loc Mentor');
  const mentee = await seedUser(menteeEmail, 'Pass1234!', 'MENTEE', 'Loc Mentee');
  await prisma.user.update({ where: { id: mentor.id }, data: { preferredLanguage: 'tr' } });
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });

  try {
    await signInAsFreshUser(page, mentorEmail, 'Pass1234!', '/mentor');
    await page.context().addCookies([{ name: 'locale', value: 'tr', url: baseURL! }]);

    await gotoSettled(page, '/mentor/invite');
    await page.locator('main input[type="email"]').fill(menteeEmail);
    await page.locator('main form button[type="submit"]').click();
    await expect(page.getByText('Bu e-posta ile zaten bir hesap var.')).toBeVisible();

    await gotoSettled(page, '/mentor/meetings');
    const [date, time] = local(-DAY).split('T');
    await page.locator('main input[type="date"]').fill(date);
    await page.locator('main input[type="time"]').fill(time);
    await expect(page.getByTestId('past-time-notice')).toBeVisible();
    await page.locator('main input[type="date"]').fill(local(2 * DAY).split('T')[0]);
    await expect(page.getByTestId('past-time-notice')).toHaveCount(0);

    // Asking for a time that is over is refused, whoever sends it.
    await signInAsFreshUser(page, menteeEmail, 'Pass1234!', '/portal');
    const refused = await page.request.post('/api/meeting-requests', {
      data: { relationId: rel.id, topic: 'Yesterday', proposedAt: new Date(Date.now() - DAY).toISOString() },
    });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('slot_in_past');
    expect(await prisma.meetingRequest.count({ where: { relationId: rel.id } })).toBe(0);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});
