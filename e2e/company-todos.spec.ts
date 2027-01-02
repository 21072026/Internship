import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { remindTodosDue } from '../src/lib/todoReminder';

// What is to be done about a company stands on its admin page and on the list of
// the person who does it.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a to-do about a company reaches the colleague it is given to', async ({ page, browser }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `CoTodo ${stamp}`, slug: `cotodo-${stamp}` } });
  const other = await prisma.organization.create({ data: { name: `CoTodo B ${stamp}`, slug: `cotodo-b-${stamp}` } });
  const emails = ['admin', 'mentor', 'mentee'].map((n) => uniqueEmail(`cot-${n}`));
  await seedUser(emails[0], 'CoTodo12345', 'ADMIN', 'Todo Admin', org.id);
  const mentor = await seedUser(emails[1], 'CoTodo12345', 'MENTOR', 'Todo Mentor', org.id);
  const mentee = await seedUser(emails[2], 'CoTodo12345', 'MENTEE', 'Todo Mentee', org.id);
  const company = await prisma.company.create({ data: { orgId: org.id, name: `Acme ${stamp}` } });
  const foreign = await prisma.company.create({ data: { orgId: other.id, name: `Foreign ${stamp}` } });
  const ctx = await browser.newContext();

  try {
    await signInAndSettle(page, emails[0], 'CoTodo12345', '/admin');
    await page.goto(`/admin/companies/${company.id}`);
    const card = page.getByTestId('company-todos');
    await card.getByTestId('company-todo-input').fill('Call back about the spring term');
    await card.getByTestId('company-todo-assignee').selectOption(mentor.id);
    await card.getByTestId('company-todo-due').fill('2036-03-01');
    await card.getByTestId('company-todo-add').click();
    await expect(card.getByText('Call back about the spring term')).toBeVisible();
    await expect(card.getByText('for Todo Mentor')).toBeVisible();
    const row = await prisma.projectTask.findFirstOrThrow({ where: { companyId: company.id } });
    expect(row).toMatchObject({ assigneeId: mentor.id, projectId: null });

    // Refused: another tenant's company, and somebody who is no colleague.
    const post = (data: object) => page.request.post('/api/todos', { data: { title: 'planted', ...data } });
    expect((await post({ companyId: foreign.id })).status()).toBe(404);
    expect((await page.request.get(`/api/todos?companyId=${foreign.id}`)).status()).toBe(404);
    expect((await post({ companyId: company.id, assigneeId: mentee.id })).status()).toBe(400);

    // The mentor finds it on their own list, and may not read or write the company's.
    const theirs = await ctx.newPage();
    await signInAndSettle(theirs, emails[1], 'CoTodo12345', '/mentor');
    await theirs.goto('/todos');
    await expect(theirs.getByTestId(`todo-${row.id}`)).toContainText(company.name);
    expect((await theirs.request.get(`/api/todos?companyId=${company.id}`)).status()).toBe(404);
    expect((await theirs.request.post('/api/todos', { data: { title: 'planted', companyId: company.id } })).status()).toBe(404);
    await theirs.getByTestId(`todo-check-${row.id}`).click();
    await expect.poll(async () => (await prisma.projectTask.findUniqueOrThrow({ where: { id: row.id } })).done).toBe(true);

    await page.reload();
    await expect(card.getByTestId(`todo-check-${row.id}`)).toHaveAccessibleName('Mark as not done');
    await card.getByTestId(`todo-delete-${row.id}`).click();
    await acceptConfirmDialog(page);
    await expect(card.getByTestId(`todo-${row.id}`)).toHaveCount(0);

    // Their own line leads back to the company.
    await expect(card.getByTestId('company-todo-quick-dates')).toHaveCount(0);
    await card.getByTestId('company-todo-input').fill('Send the contract');
    await card.getByTestId('company-todo-quick-1').click();
    await expect(card.getByTestId('company-todo-quick-1')).toHaveAttribute('aria-pressed', 'true');
    const tomorrow = await card.getByTestId('company-todo-due').inputValue();
    await card.getByTestId('company-todo-add').click();
    await expect(card.getByTestId('company-todo-input')).toHaveValue('');
    // Given to the admin with yesterday's date, the dashboard says so.
    const own = await prisma.projectTask.findFirstOrThrow({ where: { companyId: company.id, title: 'Send the contract' } });
    expect(own.dueDate?.toISOString().slice(0, 10)).toBe(tomorrow);
    await card.getByTestId(`todo-edit-${own.id}`).click();
    await card.getByTestId(`todo-edit-${own.id}-quick-7`).click();
    await expect(card.getByTestId(`todo-edit-due-${own.id}`)).not.toHaveValue(tomorrow);
    await card.getByTestId(`todo-edit-due-${own.id}`).fill(new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10));
    await card.getByTestId(`todo-save-${own.id}`).click();
    await expect(card.getByTestId(`todo-due-${own.id}`)).toHaveAttribute('data-due-tone', 'overdue');
    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-my-todos')).toContainText('1');
    await page.getByTestId('dashboard-my-todos').click();
    await page.waitForURL('**/todos');
    await page.getByRole('link', { name: company.name }).click();
    await page.waitForURL(`**/admin/companies/${company.id}`);

    // Handed over to the mentor, and never to somebody who is no colleague.
    const hand = (assigneeId: string) => page.request.patch(`/api/project-tasks/${own.id}`, { data: { assigneeId } });
    expect((await hand(mentee.id)).status()).toBe(400);
    await card.getByTestId(`todo-edit-${own.id}`).click();
    await card.getByTestId(`todo-edit-who-${own.id}`).selectOption(mentor.id);
    await card.getByTestId(`todo-save-${own.id}`).click();
    await expect(card.getByTestId(`todo-assignee-${own.id}`)).toHaveText('for Todo Mentor');
    // The team's list names the person, with their page behind the name.
    const team = await page.context().newPage();
    await team.goto('/todos?view=team');
    await expect(team.getByTestId(`todo-assignee-${own.id}`).getByRole('link', { name: 'Todo Mentor' })).toHaveAttribute('href', `/admin/mentors/${mentor.id}`);
    await team.close();
    // Several companies ticked in the list get a line each; another tenant's is skipped.
    const second = await prisma.company.create({ data: { orgId: org.id, name: `Beta ${stamp}` } });
    await page.goto('/admin/companies');
    await page.getByTestId('companies-select-all').check();
    await page.getByTestId('companies-bulk-todo').click();
    const many = page.getByTestId('companies-todo-form');
    await many.getByTestId('company-todo-input').fill('Ask for spring places');
    await many.getByTestId('company-todo-add').click();
    await expect(page.getByText('To-dos added: 2.')).toBeVisible();
    const lines = () => prisma.projectTask.findMany({ where: { title: 'Ask for spring places' , companyId: { in: [company.id, second.id, foreign.id] } } });
    expect((await lines()).map((x) => x.companyId).sort()).toEqual([company.id, second.id].sort());
    expect((await (await post({ title: 'Ask for spring places', companyIds: [second.id, foreign.id] })).json()).todos).toHaveLength(1);
    expect((await post({ companyIds: [foreign.id] })).status()).toBe(404);
    await prisma.projectTask.deleteMany({ where: { title: 'Ask for spring places', companyId: { in: [company.id, second.id] } } });
    // It is part of what stays with the mentor's account.
    const { work, items } = await (await page.request.get(`/api/admin/users/${mentor.id}/leftovers?items=1`)).json();
    expect(work.companyTodos).toBe(1);
    expect(items.companyTodos[0].name).toBe(`Send the contract · ${company.name}`);
  } finally {
    await ctx.close();
    await prisma.projectTask.deleteMany({ where: { company: { is: { orgId: { in: [org.id, other.id] } } } } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.company.deleteMany({ where: { orgId: { in: [org.id, other.id] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});

test('the bell rings once on the morning a to-do is due', async () => {
  test.skip(!!process.env.BASE_URL, 'runs the job against the local database');
  const email = uniqueEmail('cot-due');
  const person = await seedUser(email, 'CoTodo12345', 'MENTOR', 'Due Mentor');
  const today = new Date(new Date().toISOString().slice(0, 10));
  const at = (days: number, extra = {}) => ({ title: `Day ${days}`, assigneeId: person.id, dueDate: new Date(today.getTime() + days * 86_400_000), ...extra });
  try {
    await prisma.projectTask.createMany({ data: [at(0), at(-1), at(1), at(0, { done: true, title: 'Finished' })] });
    await remindTodosDue();
    await remindTodosDue();
    const bells = await prisma.notification.findMany({ where: { userId: person.id } });
    expect(bells.map((b) => [b.type, b.link])).toEqual([['project.todoDue', '/todos']]);
  } finally {
    await prisma.projectTask.deleteMany({ where: { assigneeId: person.id } });
    await cleanupByEmail(email);
  }
});
