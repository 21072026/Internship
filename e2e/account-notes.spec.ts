import crypto from 'crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { forgetCompanyContact } from '../src/lib/accountErasure';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// What happened with an account itself, and what a call was like (#4162).

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'AccountNotes123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const E = {
  admin: uniqueEmail(`an-admin-${STAMP}`),
  rep: uniqueEmail(`an-rep-${STAMP}`),
  other: uniqueEmail(`an-other-${STAMP}`),
  lead: uniqueEmail(`an-lead-${STAMP}`),
};
const CONTACT = uniqueEmail(`an-contact-${STAMP}`).toLowerCase();
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  for (const key of ['orgA', 'orgB']) {
    ids[key] = (await prisma.organization.create({ data: { name: `AN ${key} ${STAMP}`, slug: `an-${key.toLowerCase()}-${STAMP}`, vertical: 'MARKETING' } })).id;
  }
  const { stages } = templateStagePayload(defaultTemplateForVertical('MARKETING')!);
  await prisma.pipelineStage.createMany({ data: stages.map((s) => ({ ...s, orgId: ids.orgA })) });
  ids.admin = (await seedUser(E.admin, PASSWORD, 'ADMIN', `AN Admin ${STAMP}`, ids.orgA)).id;
  ids.rep = (await seedUser(E.rep, PASSWORD, 'MENTOR', `AN Rep ${STAMP}`, ids.orgA)).id;
  ids.other = (await seedUser(E.other, PASSWORD, 'MENTOR', `AN Other ${STAMP}`, ids.orgA)).id;
  ids.lead = (await seedUser(E.lead, PASSWORD, 'MENTEE', `AN Lead ${STAMP}`, ids.orgA)).id;
  ids.company = (await prisma.company.create({ data: { orgId: ids.orgA, name: `AN Acme ${STAMP}`, contactEmail: CONTACT, accountOwnerId: ids.rep } })).id;
  ids.foreignCompany = (await prisma.company.create({ data: { orgId: ids.orgB, name: `AN Elsewhere ${STAMP}`, contactEmail: CONTACT } })).id;
  ids.foreignNote = (await prisma.accountNote.create({ data: { orgId: ids.orgB, companyId: ids.foreignCompany, body: 'Other tenant', happenedAt: new Date() } })).id;
  const first = [...stages].sort((a, b) => a.order - b.order)[0].key;
  ids.relation = (await prisma.mentorshipRelation.create({ data: { orgId: ids.orgA, mentorId: ids.rep, menteeId: ids.lead, pipelineStatus: first } })).id;
});

test.afterAll(async () => {
  const orgId = { in: [ids.orgA, ids.orgB] };
  await prisma.company.deleteMany({ where: { orgId } }).catch(() => {});
  for (const email of Object.values(E)) await cleanupByEmail(email);
  for (const table of [prisma.setting, prisma.pipelineStage] as { deleteMany: (a: object) => Promise<unknown> }[]) {
    await table.deleteMany({ where: { orgId } }).catch(() => {});
  }
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('whoever looks after the account writes down a call with the company, and takes it back', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await page.getByTestId('account-note-kind').selectOption('CALL');
  await page.getByTestId('account-note-body').fill('Switchboard: call again in January');
  await page.getByTestId('account-note-save').click();
  const list = page.getByTestId('account-notes-list');
  await expect(list).toContainText('Switchboard: call again in January');
  await expect(list).toContainText('Call');
  await expect(list).toContainText(`AN Rep ${STAMP}`);
  await expect(page.getByTestId('account-note-body')).toHaveValue('');
  // It belongs to no lead: nothing was logged on a record.
  expect(await prisma.interactionLog.count({ where: { relationId: ids.relation } })).toBe(0);

  const post = (company: string, data: object) => page.request.post(`/api/companies/${company}/notes`, { data });
  expect((await post(ids.company, { body: ' ' })).status()).toBe(400);
  expect((await post(ids.company, { body: 'x', happenedAt: '2999-01-01T12:00:00Z' })).status()).toBe(400);
  expect((await post(ids.foreignCompany, { body: 'x' })).status()).toBe(404);
  expect((await page.request.delete(`/api/companies/${ids.foreignCompany}/notes/${ids.foreignNote}`)).status()).toBe(404);
  // Another tenant's note id under one's own account is no way in either.
  expect((await page.request.delete(`/api/companies/${ids.company}/notes/${ids.foreignNote}`)).status()).toBe(404);

  const note = await prisma.accountNote.findFirstOrThrow({ where: { companyId: ids.company } });
  expect(note.orgId).toBe(ids.orgA);
  // A typo is corrected in place; the hour of the call stays.
  await page.getByTestId(`account-note-edit-${note.id}`).click();
  await page.getByTestId('account-note-edit-body').fill('Switchboard: call again in March');
  await page.getByTestId('account-note-edit-kind').selectOption('EMAIL');
  await page.getByTestId('account-note-edit-save').click();
  // The open box holds the same words: saved is when it is gone.
  await expect(page.getByTestId('account-note-edit-body')).toHaveCount(0);
  await expect(list).toContainText('call again in March');
  expect(await prisma.accountNote.findUniqueOrThrow({ where: { id: note.id } })).toMatchObject({ kind: 'EMAIL', happenedAt: note.happenedAt });
  expect((await page.request.patch(`/api/companies/${ids.company}/notes/${ids.foreignNote}`, { data: { body: 'x' } })).status()).toBe(404);
  await page.getByTestId(`account-note-remove-${note.id}`).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId(`account-note-${note.id}`)).toHaveCount(0);
  expect(await prisma.accountNote.count({ where: { companyId: ids.company } })).toBe(0);
});

test('a colleague may read it where the team reads each other, and change nothing', async ({ page }) => {
  const note = await prisma.accountNote.create({ data: { orgId: ids.orgA, companyId: ids.company, authorId: ids.rep, kind: 'MEETING', body: 'Visit at the office', happenedAt: new Date() } });
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.other, PASSWORD, '/sales');
  expect((await page.request.post(`/api/companies/${ids.company}/notes`, { data: { body: 'x' } })).status()).toBe(404);
  expect([403, 404]).toContain((await page.request.delete(`/api/companies/${ids.company}/notes/${note.id}`)).status());
  expect([403, 404]).toContain((await page.request.patch(`/api/companies/${ids.company}/notes/${note.id}`, { data: { body: 'x' } })).status());
  expect(await prisma.accountNote.count({ where: { id: note.id, body: 'Visit at the office' } })).toBe(1);
});

test('an admin has the same card and may delete anybody’s note', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.admin, PASSWORD, '/admin');
  await gotoSettled(page, `/admin/companies/${ids.company}`);
  await expect(page.getByTestId('account-notes-list')).toContainText('Visit at the office');
  await expect(page.getByTestId('account-note-form')).toBeVisible();
  const note = await prisma.accountNote.findFirstOrThrow({ where: { companyId: ids.company } });
  // Deleting is the administration's, the words stay their author's.
  expect((await page.request.patch(`/api/companies/${ids.company}/notes/${note.id}`, { data: { body: 'x' } })).status()).toBe(403);
  expect((await page.request.delete(`/api/companies/${ids.company}/notes/${note.id}`)).status()).toBe(200);
});

test('forgetting the contact empties the notes of this tenant only', async () => {
  const note = await prisma.accountNote.create({ data: { orgId: ids.orgA, companyId: ids.company, body: 'Pat prefers mornings', happenedAt: new Date() } });
  await forgetCompanyContact(CONTACT, ids.orgA, crypto.randomUUID());
  expect((await prisma.accountNote.findUniqueOrThrow({ where: { id: note.id } })).body).toBe('');
  expect((await prisma.accountNote.findUniqueOrThrow({ where: { id: ids.foreignNote } })).body).toBe('Other tenant');
});

test('a call keeps who rang and how long it took; the team page adds them up', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  const post = (data: object) => page.request.post('/api/interactions', { data: { relationId: ids.relation, notes: 'Talked', date: new Date().toISOString(), ...data } });
  expect((await post({ type: 'Email', callDirection: 'OUT' })).status()).toBe(400);
  const res = await post({ type: 'Call', callDirection: 'IN', callMinutes: 12 });
  expect(res.ok(), await res.text()).toBe(true);
  const row = await prisma.interactionLog.findFirstOrThrow({ where: { relationId: ids.relation } });
  expect([row.callDirection, row.callMinutes]).toEqual(['IN', 12]);

  await gotoSettled(page, `/sales/leads/${ids.relation}`);
  await expect(page.getByTestId('call-details').first()).toContainText('12');
  await gotoSettled(page, '/sales/team');
  await expect(page.getByTestId('sales-team-calls-week')).toContainText('12');
  await expect(page.getByTestId('sales-team-calls-month')).toContainText('12');

  // Turned into an e-mail, it is no longer a call of any length.
  const put = await page.request.put(`/api/interactions/${row.id}`, { data: { type: 'Email' } });
  expect(put.ok(), await put.text()).toBe(true);
  const after = await prisma.interactionLog.findUniqueOrThrow({ where: { id: row.id } });
  expect([after.callDirection, after.callMinutes]).toEqual([null, null]);
});

test('whoever looks after the account adds and corrects its contacts; a colleague sees no names and changes nothing (#4273)', async ({ page, browser }) => {
  test.slow();
  const url = `/api/companies/${ids.company}/contacts`;
  // The test above erased the primary contact; the account has one again.
  await prisma.company.update({ where: { id: ids.company }, data: { contactName: 'Pat Primary', contactEmail: CONTACT } });
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await page.getByTestId('contact-add').click();
  await page.getByTestId('contact-add-name').fill('Dana Buyer');
  await page.getByTestId('contact-add-phone').fill('+49 30 555 0101');
  await page.getByTestId('contact-add-save').click();
  const card = page.getByTestId('company-detail-contacts');
  await expect(card).toContainText('Dana Buyer');
  const row = await prisma.companyContact.findFirstOrThrow({ where: { companyId: ids.company } });
  expect(row.orgId).toBe(ids.orgA);
  await page.getByTestId(`contact-edit-${row.id}`).click();
  await page.getByTestId(`contact-edit-${row.id}-position`).fill('Purchasing');
  await page.getByTestId('contact-edit-save').click();
  await expect(card).toContainText('Purchasing');
  // The ADMIN's part is neither offered nor accepted.
  await expect(page.getByTestId(`contact-remove-${row.id}`)).toHaveCount(0);
  await expect(page.getByTestId('contact-edit-primary')).toHaveCount(0);
  expect((await page.request.patch(`${url}/primary`, { data: { name: 'X' } })).status()).toBe(403);
  expect((await page.request.delete(`${url}/${row.id}`)).status()).toBe(403);
  expect((await page.request.post(`${url}/${row.id}/primary`)).status()).toBe(403);
  expect((await page.request.post(`/api/companies/${ids.foreignCompany}/contacts`, { data: { name: 'X' } })).status()).toBe(404);

  const context = await browser.newContext({ extraHTTPHeaders: asHost(MARKETING_HOST) });
  const colleague = await context.newPage();
  await signInAndSettle(colleague, E.other, PASSWORD, '/sales');
  expect((await colleague.request.post(url, { data: { name: 'X' } })).status()).toBe(404);
  expect((await colleague.request.patch(`${url}/${row.id}`, { data: { name: 'X' } })).status()).toBe(404);
  await colleague.goto(`/sales/accounts/${ids.company}`);
  await expect(colleague.getByText('Dana Buyer')).toHaveCount(0);
  await context.close();
  expect((await prisma.companyContact.findUniqueOrThrow({ where: { id: row.id } })).name).toBe('Dana Buyer');
});
