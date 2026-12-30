import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST, signInViaApi } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * Two leads at one account, each about its own person (#4273,
 * docs/company-contacts.md § Leads): the lead page, its editor and the search
 * read that person; no change to the address book makes a lead show the other.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org, example addresses.
 */

const PASSWORD = 'OwnContact123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const host = asHost(MARKETING_HOST);
const emails = { rep: uniqueEmail('oc-rep'), rep2: uniqueEmail('oc-rep2'), admin: uniqueEmail('oc-admin') };
const ada = `ada-${STAMP}@shop.example`;
const bob = `bob-${STAMP}@shop.example`;

let orgId = '';
let rep: APIRequestContext;
let admin: APIRequestContext;
const ids = { company: '', other: '', bob: '', adaLead: '', bobLead: '', rep2: '' };

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Own ${STAMP}`, slug: `own-contact-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  const repUser = await seedUser(emails.rep, PASSWORD, 'MENTOR', `OC Rep ${STAMP}`, orgId);
  ids.rep2 = (await seedUser(emails.rep2, PASSWORD, 'MENTOR', `OC Rep2 ${STAMP}`, orgId)).id;
  await seedUser(emails.admin, PASSWORD, 'ADMIN', `OC Admin ${STAMP}`, orgId);
  ids.company = (await prisma.company.create({ data: { orgId, name: `Two Leads ${STAMP}`, contactName: 'Ada First', contactEmail: ada, contactPhone: '+49 30 111' } })).id;
  ids.other = (await prisma.company.create({ data: { orgId, name: `Elsewhere ${STAMP}` } })).id;
  ids.bob = (await prisma.companyContact.create({ data: { orgId, companyId: ids.company, name: 'Bob Second', email: bob, position: 'Buyer' } })).id;
  const lead = async (fullName: string, contactId: string | null) => {
    const user = await prisma.user.create({
      data: { orgId, email: `oc-${crypto.randomBytes(4).toString('hex')}@import.local`, password: 'x', role: 'MENTEE', fullName, skills: [], companyId: ids.company },
    });
    return (await prisma.mentorshipRelation.create({ data: { orgId, mentorId: repUser.id, menteeId: user.id, companyId: ids.company, contactId, pipelineStatus: 'LEAD_CONTACTED' } })).id;
  };
  ids.adaLead = await lead('Ada First', null);
  ids.bobLead = await lead('Bob Second', ids.bob);
  const context = async (email: string) => {
    const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: host });
    expect((await signInViaApi(ctx, email, PASSWORD, { host: MARKETING_HOST })).ok).toBe(true);
    return ctx;
  };
  [rep, admin] = [await context(emails.rep), await context(emails.admin)];
});

test.afterAll(async () => {
  await rep?.dispose();
  await admin?.dispose();
  await prisma.auditLog.deleteMany({ where: { orgId } });
  await prisma.mentorshipRelation.updateMany({ where: { orgId }, data: { previousRelationId: null } });
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { orgId } });
  await prisma.company.deleteMany({ where: { orgId } });
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
});

/** The address of the person a lead is about, as the database has it. */
async function personOf(relationId: string) {
  const r = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relationId }, include: { contact: true, company: true } });
  return r.contact ? r.contact.email : r.company!.contactEmail;
}

test('each lead page shows its own person, and correcting one leaves the other alone', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.bobLead}`);
  const person = page.getByTestId('sales-lead-contact-person');
  await expect(person).toContainText(bob);
  // Bob has no phone: blank, never the primary contact's.
  await expect(page.getByTestId('sales-lead')).not.toContainText('+49 30 111');

  await page.getByTestId('sales-lead-contact-edit').click();
  await page.getByTestId('sales-lead-contact-input-phone').fill('+49 30 222');
  await page.getByTestId('sales-lead-contact-save').click();
  await expect(person).toContainText('+49 30 222');
  expect(await prisma.companyContact.findUniqueOrThrow({ where: { id: ids.bob } })).toMatchObject({ email: bob, phone: '+49 30 222' });
  expect(await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).toMatchObject({ contactEmail: ada, contactPhone: '+49 30 111' });

  await gotoSettled(page, `/sales/leads/${ids.adaLead}`);
  await expect(person).toContainText(ada);
  await expect(person).not.toContainText(bob);
});

test('the primary contact’s address is taken for the second person too', async () => {
  const res = await rep.patch(`/api/sales/leads/${ids.bobLead}/contact`, { data: { name: 'Bob Second', email: ada } });
  expect(res.status()).toBe(409);
  expect(await res.json()).toEqual({ code: 'duplicate_email' });
});

test('an address finds the lead it belongs to, not the other one', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/leads?q=${encodeURIComponent(bob)}`);
  await expect(page.locator(`a[href*="${ids.bobLead}"]`).first()).toBeAttached();
  await expect(page.locator(`a[href*="${ids.adaLead}"]`)).toHaveCount(0);
  const hits = async (q: string) => (await (await rep.get(`/api/search?q=${encodeURIComponent(q)}`)).json()).users.map((u: { relationId: string }) => u.relationId);
  expect(await hits(ada)).toEqual([ids.adaLead]);
  expect(await hits(bob)).toEqual([ids.bobLead]);
  const { users } = await (await admin.get(`/api/search?q=${encodeURIComponent(bob)}`)).json();
  expect(users.map((u: { email: string }) => u.email)).toEqual([bob]);
});

test('a contact with a lead is neither removed nor moved away', async () => {
  const url = `/api/companies/${ids.company}/contacts/${ids.bob}`;
  for (const res of [await admin.delete(url), await admin.post(`${url}/move`, { data: { companyId: ids.other } })]) {
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe('contact_has_lead');
  }
  expect(await personOf(ids.bobLead)).toBe(bob);
});

test('a hand-off and a new primary contact keep both leads on their person', async () => {
  const handed = await rep.post(`/api/sales/leads/${ids.bobLead}/handoff`, { data: { toUserId: ids.rep2, action: 'call', note: 'Bob asked for you' } });
  expect(handed.status(), await handed.text()).toBe(200);
  ids.bobLead = (await prisma.mentorshipRelation.findFirstOrThrow({ where: { orgId, mentorId: ids.rep2, status: 'ACTIVE' } })).id;
  expect(await personOf(ids.bobLead)).toBe(bob);

  expect((await admin.post(`/api/companies/${ids.company}/contacts/${ids.bob}/primary`)).status()).toBe(200);
  expect((await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).contactEmail).toBe(bob);
  expect(await personOf(ids.bobLead)).toBe(bob);
  expect(await personOf(ids.adaLead)).toBe(ada);
});

test('forgetting a person empties their row; the lead never shows the other person', async () => {
  const res = await admin.post('/api/admin/company-contacts/forget', { data: { email: ada, confirmEmail: ada, adminPassword: PASSWORD } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await res.json()).contacts).toBe(1);
  const relation = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.adaLead }, include: { contact: true } });
  expect(relation.contact).toMatchObject({ name: 'Erased contact', email: null, phone: null, position: null });
});
