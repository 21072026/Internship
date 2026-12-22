import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { MENTOR_NAV_LINKS, MENTOR_NAV_SECTIONS, sectionNavLinks } from '../src/lib/navLinks';

// #4144: the mentee cards name the pipeline stage, and the sidebar is sectioned
// without losing a link.
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('mentee cards show the stage; every mentor page is still in the menu', async ({ page }) => {
  const mentorEmail = uniqueEmail('cardmentor');
  const menteeEmail = uniqueEmail('cardmentee');
  const mentor = await seedUser(mentorEmail, 'MentorPass123', 'MENTOR', 'Card Mentor');
  const mentee = await seedUser(menteeEmail, 'x', 'MENTEE', 'Card Mentee');
  await prisma.user.update({ where: { id: mentee.id }, data: { university: 'Example University', department: null } });
  const relation = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450' },
  });
  const teamCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/sales/team')) teamCalls.push(r.url()); });

  try {
    await signInAndSettle(page, mentorEmail, 'MentorPass123', '/mentor');
    await expect(page.getByTestId(`mentee-stage-${relation.id}`)).toContainText('Internship in progress');

    const sidebar = page.locator('body');
    for (const link of MENTOR_NAV_LINKS) await expect(sidebar.locator(`[data-tour-id="nav-${link.key}"]`)).toHaveCount(1);
    for (const section of MENTOR_NAV_SECTIONS) await expect(page.getByTestId(`mentor-nav-section-${section}`)).toBeVisible();
    expect(sectionNavLinks(MENTOR_NAV_LINKS).flatMap((s) => s.links)).toHaveLength(MENTOR_NAV_LINKS.length);

    await gotoSettled(page, '/mentor/mentees');
    const card = page.getByTestId(`mentee-card-${relation.id}`);
    await expect(card.getByTestId(`mentee-stage-${relation.id}`)).toContainText('Internship in progress');
    await expect(card.getByText('Example University', { exact: true })).toBeVisible();

    await gotoSettled(page, '/mentor/board');
    await expect(page.getByTestId('board-card')).toHaveCount(1, { timeout: 20_000 });
    expect(teamCalls).toEqual([]);
  } finally {
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
  }
});
