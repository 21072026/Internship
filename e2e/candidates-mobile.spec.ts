import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function expectTouchTarget(locator: import('@playwright/test').Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
}

test('candidates are usable without horizontal overflow on mobile and keep the desktop list', async ({ page }) => {
  const adminEmail = uniqueEmail('candidates-mobile-admin');
  const mentorEmail = uniqueEmail('candidates-mobile-mentor');
  const menteeEmail = uniqueEmail('candidates-mobile-mentee');
  const password = 'AdminPass123';
  await seedUser(adminEmail, password, 'ADMIN', 'Mobile Candidates Admin');
  const mentor = await seedUser(mentorEmail, 'x', 'MENTOR', 'Mobile Candidate Mentor');
  const mentee = await seedUser(menteeEmail, 'x', 'MENTEE', 'Mobile Candidate Name That Wraps Safely');

  await prisma.user.update({
    where: { id: mentee.id },
    data: {
      university: 'Mobile Test University With A Long Name',
      department: 'Computer Science',
      graduationYear: 2027,
      city: 'A Long Mobile Test City',
      skills: ['TypeScript', 'Responsive interface design'],
    },
  });
  await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, pipelineStatus: 'APPLICATION_100' },
  });

  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await signInAndSettle(page, adminEmail, password, '/admin');
    await page.goto('/admin/candidates');

    const search = page.getByTestId('candidates-search-input');
    const filterToggle = page.getByTestId('candidates-mobile-filter-toggle');
    // The top bar's own button: the menu behind "Open menu" has a "Messages" link too.
    await expectTouchTarget(page.locator('[data-app-chrome]').getByTitle('Messages'));
    await expectTouchTarget(page.getByRole('button', { name: 'Open menu' }));
    await filterToggle.click();
    await expect(search).toBeVisible();
    await search.fill(menteeEmail);

    const mobileList = page.getByTestId('candidates-mobile-list');
    const mobileCard = page.getByTestId(`candidate-mobile-card-${mentee.id}`);
    await expect(mobileList).toBeVisible({ timeout: 10_000 });
    await expect(mobileCard).toBeVisible();
    await expect(mobileCard.getByText(mentee.fullName)).toBeVisible();
    await expect(mobileCard.getByTestId('candidate-mobile-stage')).toBeVisible();
    const stageLabel = (await mobileCard.getByTestId('candidate-mobile-stage').innerText()).trim();
    await expect(mobileCard.getByText(/Mobile Candidate Mentor/)).toBeVisible();

    for (const testId of [
      'candidates-search-input',
      'candidates-skill-filter',
      'candidates-year-filter',
      'candidates-city-filter',
      'candidates-project-filter',
      'candidates-source-filter',
      'candidates-stage-filter',
    ]) {
      const target = page.getByTestId(testId);
      await expect(target).toBeVisible();
      await expectTouchTarget(target);
    }
    await expectTouchTarget(filterToggle);
    await expectTouchTarget(page.getByTestId('candidates-tab-active'));
    await expectTouchTarget(page.getByTestId('candidates-tab-archived'));

    await page.getByRole('button', { name: 'Open menu' }).click();
    await expectTouchTarget(page.getByRole('button', { name: 'Close menu' }));
    await page.getByRole('button', { name: 'Close menu' }).click();

    const hasHorizontalOverflow = await page.evaluate(() => {
      const element = document.scrollingElement;
      if (!element) return true;
      return element.scrollWidth > element.clientWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByTestId('candidates-desktop-list')).toBeVisible();
    await expect(mobileList).toBeHidden();
    await expect(page.getByTestId(`candidate-card-${mentee.id}`)).toBeVisible();
    // The desktop card names the stage too, not only that somebody is assigned.
    await expect(page.getByTestId(`candidate-stage-${mentee.id}`)).toHaveText(stageLabel);
  } finally {
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(adminEmail);
  }
});
