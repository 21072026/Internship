import { test, expect } from '@playwright/test';
import { prisma, cleanupByEmail, uniqueEmail, seedUser } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

/** A person's record page: a long list in one card must not push the others off the screen. */
const PASSWORD = 'ShortLists123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('long lists on a candidate page are cut, open on demand, and show a row just added', async ({ page }) => {
  test.setTimeout(120_000);
  const [adminEmail, mentorEmail, menteeEmail] = ['sl-admin', 'sl-mentor', 'sl-mentee'].map((p) => uniqueEmail(p).toLowerCase());
  try {
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'List Admin');
    const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'List Mentor');
    const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'List Mentee');
    const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });
    const day = (n: number) => new Date(Date.UTC(2027, 0, n + 1));
    await prisma.projectTask.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i}`, assigneeId: mentee.id, createdById: mentor.id, dueDate: day(i) })) });
    await prisma.goal.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ relationId: relation.id, title: `Goal ${i}`, createdByRole: 'MENTOR', createdAt: day(i) })) });
    await prisma.interactionLog.createMany({ data: Array.from({ length: 6 }, (_, i) => ({ relationId: relation.id, type: 'Meeting', notes: `Talk ${i}`, date: day(i) })) });

    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await page.goto(`/admin/candidates/${mentee.id}`);
    const todos = page.getByTestId('person-todos');
    await expect(todos.getByText('Task 7', { exact: true })).toBeVisible();
    await expect(todos.getByText('Task 8', { exact: true })).toHaveCount(0);
    // One over the limit is simply shown.
    await expect(page.getByTestId('interactions-more')).toHaveCount(0);

    // The new to-do has no date and sorts to the very end: the list opens for it.
    await page.getByTestId('assign-todo-input').fill('Brand new task');
    await page.getByTestId('assign-todo').click();
    await expect(todos.getByText('Brand new task', { exact: true })).toBeVisible();
    await page.getByTestId('person-todos-more').click();
    await expect(todos.getByText('Brand new task', { exact: true })).toHaveCount(0);

    const goals = page.getByTestId('active-goals');
    await expect(goals.getByText('Goal 7', { exact: true })).toBeVisible();
    await expect(goals.getByText('Goal 0', { exact: true })).toHaveCount(0);
    await page.getByTestId('goals-more').click();
    await expect(goals.getByText('Goal 0', { exact: true })).toBeVisible();
    await expect(page.getByTestId('goals-more')).toHaveAttribute('aria-expanded', 'true');
  } finally {
    for (const e of [menteeEmail, mentorEmail, adminEmail]) await cleanupByEmail(e);
  }
});
