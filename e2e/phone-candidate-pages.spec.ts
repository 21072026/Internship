import { test, expect, type Locator } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.use({ viewport: { width: 375, height: 664 } });
test.afterAll(async () => { await prisma.$disconnect(); });

/** How far the content of a box reaches past its right edge, in px. */
const spill = (box: Locator) => box.evaluate((el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().right - el.getBoundingClientRect().right;
});

// German is the longest language here: "KI-Zusammenfassung" stood outside its own
// button and "Interaktionsprotokoll (2)" ran into the one beside it.
test('the interaction log of a mentee fits a phone in German', async ({ page, context, baseURL }) => {
  const mentor = await seedUser(uniqueEmail('phone-log-mentor'), 'MentorPass123', 'MENTOR', 'Phone Mentor');
  const mentee = await seedUser(uniqueEmail('phone-log-mentee'), 'MenteePass123', 'MENTEE', 'Phone Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
  try {
    await prisma.interactionLog.create({ data: { relationId: rel.id, type: 'Meeting', notes: 'Kick-off', date: new Date() } });
    await prisma.user.update({ where: { id: mentor.id }, data: { preferredLanguage: 'de' } });
    await context.addCookies([{ name: 'locale', value: 'de', url: baseURL! }]);
    await signInAsFreshUser(page, mentor.email, 'MentorPass123', '/mentor');
    await page.goto(`/mentor/mentees/${rel.id}`);

    const summary = page.getByRole('button', { name: 'KI-Zusammenfassung' });
    await expect(summary).toBeVisible();
    expect(await spill(summary)).toBeLessThanOrEqual(0);

    const log = page.locator('#interactions');
    const edge = (box: Locator) => box.evaluate((el) => el.getBoundingClientRect().right);
    expect(await edge(summary)).toBeLessThanOrEqual(await edge(page.getByTestId('interaction-summary')));
    const title = await log.getByRole('heading', { name: /Interaktionsprotokoll/ }).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { right, bottom } = range.getBoundingClientRect();
      return { right, bottom };
    });
    const add = await log.getByRole('button', { name: 'Protokoll hinzufügen' }).evaluate((el) => {
      const { left, top } = el.getBoundingClientRect();
      return { left, top };
    });
    expect(add.left >= title.right + 8 || add.top >= title.bottom).toBe(true);

    // The counter of a text field stands inside the field, not on its border.
    const counter = page.getByTestId('textarea-counter').first();
    await counter.scrollIntoViewIfNeeded();
    const gap = await counter.evaluate((el) => el.parentElement!.querySelector('textarea')!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(4);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(mentee.email);
    await cleanupByEmail(mentor.email);
  }
});
