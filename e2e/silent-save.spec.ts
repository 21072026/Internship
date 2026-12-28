import { test, expect } from '@playwright/test';
import { dictionaries } from '../src/i18n/dictionaries';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAsFreshUser } from './helpers/auth';

// A save that did not go through says so and keeps what was typed (#4191).

const copy = dictionaries.en;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a private note survives a dropped connection and a refusal, and both are said', async ({ page }) => {
  const mentorEmail = uniqueEmail('silent-mentor');
  const menteeEmail = uniqueEmail('silent-mentee');
  const mentor = await seedUser(mentorEmail, 'MentorPass123', 'MENTOR', 'Silent Mentor');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Silent Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });

  try {
    await signInAsFreshUser(page, mentorEmail, 'MentorPass123', '/mentor');
    await gotoSettled(page, `/mentor/mentees/${rel.id}`);
    const panel = page.getByTestId('relation-notes-panel');
    const box = panel.locator('textarea');
    const add = panel.getByRole('button', { name: /^Add note$/i });
    await box.fill('Prefers short calls.');

    let answer: 'drop' | 'refuse' | 'pass' = 'drop';
    await page.route('**/api/relation-notes', (route) => {
      if (route.request().method() !== 'POST' || answer === 'pass') return route.continue();
      if (answer === 'drop') return route.abort('internetdisconnected');
      return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many requests' }) });
    });

    await add.click();
    await expect(page.getByText(copy.apiErrors.codes.no_connection)).toBeVisible();
    await expect(box).toHaveValue('Prefers short calls.');

    answer = 'refuse';
    await add.click();
    await expect(page.getByText(copy.apiErrors.tooMany)).toBeVisible();
    await expect(box).toHaveValue('Prefers short calls.');

    answer = 'pass';
    await add.click();
    await expect(box).toHaveValue('');
    await expect(panel.getByText('Prefers short calls.')).toBeVisible();
    expect(await prisma.relationNote.count({ where: { relationId: rel.id } })).toBe(1);
  } finally {
    await prisma.relationNote.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});

test('the forgotten-password page does not claim a mail it never asked for', async ({ page }) => {
  await gotoSettled(page, '/auth/forgot');
  await page.route('**/api/auth/forgot', (route) => route.abort('internetdisconnected'));
  await page.locator('input[type="email"]').fill('someone@example.com');
  await page.getByRole('button', { name: copy.auth.forgotSubmit }).click();
  await expect(page.getByText(copy.apiErrors.codes.no_connection)).toBeVisible();
  await expect(page.getByText(copy.auth.forgotSent)).toHaveCount(0);
});
