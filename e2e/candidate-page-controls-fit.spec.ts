import { test, expect, type Locator } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => { await prisma.$disconnect(); });

/** The controls of a card that reach past its edge, with how far. */
const outside = (card: Locator) => card.evaluate((el) => {
  const edge = el.getBoundingClientRect().right;
  return [...el.querySelectorAll('button, select, input, textarea')]
    .map((c) => ({ by: Math.round(c.getBoundingClientRect().right - edge), name: c.textContent!.trim().slice(0, 30) }))
    .filter((c) => c.by > 0);
});

// At 1024 px the side menu leaves each of the three columns about as wide as a phone,
// and on a phone the whole row was wider than its card: the archive button, the score
// fields and the meeting rhythm stood half under the next card, out of reach.
for (const width of [375, 1024, 1280]) {
  test(`the controls of a candidate page stay inside their cards at ${width} px`, async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width, height: 768 });
    const admin = await seedUser(uniqueEmail('fit-admin'), 'AdminPass123', 'ADMIN', 'Fit Admin');
    const mentor = await seedUser(uniqueEmail('fit-mentor'), 'MentorPass123', 'MENTOR', 'Fit Mentor');
    const mentee = await seedUser(uniqueEmail('fit-mentee'), 'MenteePass123', 'MENTEE', 'Fit Mentee');
    const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
    const org = await prisma.organization.create({ data: { name: 'Fit Org', slug: `fit-org-${mentee.id}` } });
    const requirement = await prisma.documentRequirement.create({ data: { orgId: org.id, key: `fit-${mentee.id}`, labels: { en: 'Contract' } } });
    try {
      await prisma.user.update({ where: { id: admin.id }, data: { preferredLanguage: 'de' } });
      await context.addCookies([{ name: 'locale', value: 'de', url: baseURL! }]);
      // Waiting for review: that badge is what left no room for the document's name.
      await prisma.document.create({ data: {
        ownerId: mentee.id, uploaderId: admin.id, requirementId: requirement.id, type: 'CONTRACT', reviewStatus: 'PENDING',
        title: 'Praktikumsvertrag', filename: 'v.pdf', contentType: 'application/pdf', size: 8, data: Buffer.from('%PDF-1.4'),
      } });
      await signInAsFreshUser(page, admin.email, 'AdminPass123', '/admin');
      await page.goto(`/admin/candidates/${mentee.id}`);

      for (const id of ['relation-cadence', 'goals-panel', 'evaluation-panel']) {
        const card = page.getByTestId(id);
        await expect(card.locator('select').first()).toBeVisible();
        expect(await outside(card), id).toEqual([]);
        // A column narrower than a phone leaves no room to type in.
        expect((await card.boundingBox())!.width, id).toBeGreaterThan(260);
      }

      const title = page.locator('#documents').getByText('Praktikumsvertrag', { exact: true });
      await expect(title).toBeVisible();
      expect((await title.boundingBox())!.width).toBeGreaterThan(120);
    } finally {
      await prisma.organization.delete({ where: { id: org.id } });
      await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
      for (const u of [mentee, mentor, admin]) await cleanupByEmail(u.email);
    }
  });
}
