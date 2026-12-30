import crypto from 'crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { MARKETING_HOST, asHost, gotoSettled, signInAndSettle } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// To-dos about a sales lead (#4273): the owner's ordinary to-dos, on the lead
// page too, moving with the lead on a hand-off.

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'LeadTodos123!';
const STAMP = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
const E = {
  rep: uniqueEmail(`lt-rep-${STAMP}`),
  colleague: uniqueEmail(`lt-col-${STAMP}`),
  lead: uniqueEmail(`lt-lead-${STAMP}`),
};
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  ids.org = (await prisma.organization.create({ data: { name: `LT ${STAMP}`, slug: `lt-${STAMP}`, vertical: 'MARKETING' } })).id;
  const { stages } = templateStagePayload(defaultTemplateForVertical('MARKETING')!);
  await prisma.pipelineStage.createMany({ data: stages.map((s) => ({ ...s, orgId: ids.org })) });
  ids.rep = (await seedUser(E.rep, PASSWORD, 'MENTOR', `LT Rep ${STAMP}`, ids.org)).id;
  ids.colleague = (await seedUser(E.colleague, PASSWORD, 'MENTOR', `LT Colleague ${STAMP}`, ids.org)).id;
  ids.lead = (await seedUser(E.lead, PASSWORD, 'MENTEE', `LT Lead ${STAMP}`, ids.org)).id;
  const first = [...stages].sort((a, b) => a.order - b.order)[0].key;
  ids.relation = (await prisma.mentorshipRelation.create({ data: { orgId: ids.org, mentorId: ids.rep, menteeId: ids.lead, pipelineStatus: first } })).id;
  // A record with history gets a new row on a hand-off, not a new owner in place.
  await prisma.interactionLog.create({ data: { relationId: ids.relation, type: 'Call', date: new Date(), notes: 'First call' } });
});

test.afterAll(async () => {
  await prisma.projectTask.deleteMany({ where: { assigneeId: { in: [ids.rep, ids.colleague] } } }).catch(() => {});
  for (const email of Object.values(E)) await cleanupByEmail(email);
  await prisma.pipelineStage.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: ids.org } }).catch(() => {});
  await prisma.$disconnect();
});

test('the owner notes work on the lead, finds it on their list, and ticks it off', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.relation}`);
  const card = page.getByTestId('lead-todos');
  await card.getByTestId('lead-todo-add').click();
  await expect(card.getByTestId('lead-todo-error')).toHaveText('This field is required.');
  for (const [title, due] of [['Send the price list', '2026-01-05'], ['Prepare the contract', '']]) {
    await card.getByTestId('lead-todo-input').fill(title);
    if (due) await card.getByTestId('lead-todo-due').fill(due);
    await card.getByTestId('lead-todo-add').click();
    await expect(card.getByTestId('lead-todos-list')).toContainText(title);
    await expect(card.getByTestId('lead-todo-input')).toHaveValue('');
  }
  await expect(card).toContainText('Overdue');
  const task = await prisma.projectTask.findFirstOrThrow({ where: { relationId: ids.relation, title: 'Send the price list' } });
  expect([task.assigneeId, task.createdById]).toEqual([ids.rep, ids.rep]);
  // The follow-up is another thing and stays as it was.
  expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.relation } })).nextActionAt).toBeNull();

  await gotoSettled(page, '/sales');
  await expect(page.getByTestId(`sales-today-todo-${task.id}`)).toHaveAttribute('href', `/sales/leads/${ids.relation}`);
  await gotoSettled(page, '/todos');
  await expect(page.getByTestId(`todo-lead-${task.id}`)).toHaveText(`LT Lead ${STAMP}`);
  await page.getByTestId(`todo-lead-${task.id}`).click();
  await page.waitForURL(/\/sales\/leads\//);
  await card.getByTestId(`todo-check-${task.id}`).click();
  await expect.poll(async () => (await prisma.projectTask.findUniqueOrThrow({ where: { id: task.id } })).done).toBe(true);
});

test('nobody else adds to the lead', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.colleague, PASSWORD, '/sales');
  const post = (data: object) => page.request.post('/api/todos', { data });
  expect((await post({ title: 'Mine now', relationId: ids.relation })).status()).toBe(404);
  expect((await post({ title: 'Mine now', relationId: 'no-such-lead' })).status()).toBe(404);
  expect(await prisma.projectTask.count({ where: { title: 'Mine now' } })).toBe(0);
});

test('a hand-off takes the open to-dos along and leaves the finished one', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  // Only for the owner themselves, never put on a colleague's list this way.
  expect((await page.request.post('/api/todos', { data: { title: 'x', relationId: ids.relation, assigneeId: ids.lead } })).status()).toBe(404);
  const res = await page.request.post(`/api/sales/leads/${ids.relation}/handoff`, { data: { toUserId: ids.colleague, action: 'call', note: 'Take it from here' } });
  expect(res.status(), await res.text()).toBe(200);
  const moved = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId: ids.lead, mentorId: ids.colleague } });
  expect(moved.id).not.toBe(ids.relation);
  const rows = await prisma.projectTask.findMany({ where: { createdById: ids.rep }, orderBy: { title: 'asc' } });
  expect(rows.map((r) => [r.title, r.assigneeId, r.relationId])).toEqual([
    ['Prepare the contract', ids.colleague, moved.id],
    ['Send the price list', ids.rep, ids.relation],
  ]);
});
