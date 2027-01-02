import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// Who can take the next mentee, on the mentor list (#4986).

const PASSWORD = 'MentorFilter123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the mentor list narrows to who has room, is full, takes nobody or has people waiting', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Mentor Filter ${stamp}`, slug: `mfil-${stamp}` } });
  const mails: string[] = [];
  const person = async (role: 'ADMIN' | 'MENTOR' | 'MENTEE', name: string) => {
    const mail = uniqueEmail('mfil');
    mails.push(mail);
    return seedUser(mail, PASSWORD, role, name, org.id);
  };
  try {
    await person('ADMIN', 'Filter Admin');
    const room = await person('MENTOR', 'Arda Room');
    const full = await person('MENTOR', 'Berk Full');
    const closed = await person('MENTOR', 'Cem Closed');
    await prisma.user.update({ where: { id: room.id }, data: { skills: ['React'], mentorCapacity: 3 } });
    await prisma.user.update({ where: { id: full.id }, data: { mentorCapacity: 1 } });
    await prisma.user.update({ where: { id: closed.id }, data: { acceptingMentees: false } });
    const mentee = await person('MENTEE', 'Waiting Mentee');
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: full.id, menteeId: mentee.id, nextActionAt: new Date(Date.now() - 3 * 86_400_000) } });

    await signInAndSettle(page, mails[0], PASSWORD, '/admin');
    await page.goto('/admin/mentors');
    const names = page.locator('a[href^="/admin/mentors/"]').filter({ hasText: /Room|Full|Closed/ });
    await expect(names).toHaveCount(3);
    await expect(page.getByTestId(`not-accepting-${closed.id}`)).toBeVisible();
    await expect(page.getByTestId(`not-accepting-${room.id}`)).toHaveCount(0);

    for (const [show, expected] of [
      ['available', ['Arda Room']],
      ['at_capacity', ['Berk Full']],
      ['not_accepting', ['Cem Closed']],
      ['waiting', ['Berk Full']],
    ] as const) {
      await page.getByTestId('mentors-show').selectOption(show);
      await expect(names).toHaveText([...expected]);
    }
    await expect(page).toHaveURL(/show=waiting/);
    await page.getByTestId('mentors-show').selectOption('no_expertise');
    await expect(names).toHaveCount(2);

    await page.getByTestId('mentors-show').selectOption('');
    await page.getByTestId('mentors-sort').selectOption('name');
    await expect(names).toHaveText(['Arda Room', 'Berk Full', 'Cem Closed']);
    await page.getByTestId('mentors-sort').selectOption('most');
    await expect(names).toHaveText(['Berk Full', 'Arda Room', 'Cem Closed']);

    // Two of them get the same to-do; a closed account is skipped, and refused alone.
    await page.getByTestId(`mentor-tick-${room.id}`).check();
    await page.getByTestId(`mentor-tick-${full.id}`).check();
    await page.getByTestId('mentors-bulk-todo').click();
    await page.getByTestId('company-todo-input').fill('Hand in the term review');
    await page.getByTestId('company-todo-add').click();
    await expect(page.getByText('To-dos added: 2.')).toBeVisible();
    const given = () => prisma.projectTask.findMany({ where: { title: 'Hand in the term review', assigneeId: { in: [room.id, full.id, closed.id, mentee.id] } } });
    expect((await given()).map((x) => x.assigneeId).sort()).toEqual([room.id, full.id].sort());
    expect(await prisma.notification.count({ where: { userId: { in: [room.id, full.id] } } })).toBe(2);
    const post = (assigneeIds: string[]) => page.request.post('/api/todos', { data: { title: 'Hand in the term review', assigneeIds } });
    await prisma.user.update({ where: { id: full.id }, data: { isActive: false } });
    expect((await (await post([closed.id, full.id])).json()).todos).toHaveLength(1);
    expect((await post([full.id])).status()).toBe(403);

    // The candidate list gives its people one the same way.
    await page.goto('/admin/candidates');
    await page.getByTestId(`candidate-card-${mentee.id}`).getByRole('checkbox').check();
    await page.getByTestId('bulk-todo').click();
    await page.getByTestId('candidates-todo-form').getByTestId('company-todo-input').fill('Hand in the term review');
    await page.getByTestId('company-todo-add').click();
    await expect(page.getByTestId('candidates-todo-form')).toHaveCount(0);
    expect((await given()).filter((x) => x.assigneeId === mentee.id)).toHaveLength(1);
  } finally {
    await prisma.projectTask.deleteMany({ where: { title: 'Hand in the term review', assignee: { is: { orgId: org.id } } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const mail of mails) await cleanupByEmail(mail);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
