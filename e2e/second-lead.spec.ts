import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST, signInViaApi } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * A further lead at an existing account (#4273, src/lib/secondLead.ts): off by
 * default; once the org allows it the "already exists" notice offers it, the
 * new lead has its own person and record, one person never gets two open leads,
 * a rep reaches their own accounts only, and an account event moves the one
 * trial or customer — or nothing.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org, example addresses.
 */

const PASSWORD = 'SecondLead123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const SLUG = `e2e-second-${STAMP}`;
const host = asHost(MARKETING_HOST);
const emails = { rep: uniqueEmail('sl-rep'), rep2: uniqueEmail('sl-rep2'), admin: uniqueEmail('sl-admin') };
const NAME = `Second Shop ${STAMP}`;
const ada = `ada-${STAMP}@shop.example`;
const bob = `bob-${STAMP}@shop.example`;
const key = `icrm_${crypto.randomBytes(24).toString('hex')}`;

let orgId = '';
let companyId = '';
const ctx = {} as Record<'rep' | 'rep2' | 'admin', APIRequestContext>;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Second ${STAMP}`, slug: `second-lead-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  await seedUser(emails.rep, PASSWORD, 'MENTOR', `SL Rep ${STAMP}`, orgId);
  await seedUser(emails.rep2, PASSWORD, 'MENTOR', `SL Rep2 ${STAMP}`, orgId);
  await seedUser(emails.admin, PASSWORD, 'ADMIN', `SL Admin ${STAMP}`, orgId);
  await prisma.integrationSource.create({ data: { orgId, slug: SLUG, label: 'E2E Second' } });
  await prisma.apiKey.create({
    data: { name: SLUG, hashedKey: crypto.createHash('sha256').update(key).digest('hex'), scopes: 'companies:write', orgId },
  });
  for (const who of ['rep', 'rep2', 'admin'] as const) {
    ctx[who] = await playwright.request.newContext({ baseURL, extraHTTPHeaders: host });
    expect((await signInViaApi(ctx[who], emails[who], PASSWORD, { host: MARKETING_HOST })).ok).toBe(true);
  }
});

test.afterAll(async () => {
  for (const c of Object.values(ctx)) await c.dispose();
  await prisma.integrationEvent.deleteMany({ where: { orgId } });
  await prisma.integrationSource.deleteMany({ where: { orgId } });
  await prisma.apiKey.deleteMany({ where: { orgId } });
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
  await prisma.company.deleteMany({ where: { orgId } });
  await prisma.user.deleteMany({ where: { orgId } });
  await prisma.setting.deleteMany({ where: { orgId } });
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
});

const add = (who: 'rep' | 'rep2', data: Record<string, string>) => ctx[who].post('/api/sales/leads', { data: { name: NAME, country: 'DE', ...data } });
const leads = () => prisma.mentorshipRelation.findMany({ where: { orgId, companyId }, orderBy: { startDate: 'asc' }, include: { contact: true, mentee: true } });

test('off by default: an existing account is refused, and naming it does not help', async () => {
  const first = await add('rep', { contactName: 'Ada First', contactEmail: ada });
  expect(first.status()).toBe(201);
  companyId = (await first.json()).companyId;

  const again = await add('rep', { contactName: 'Bob Second', contactEmail: bob });
  expect(again.status()).toBe(409);
  expect(await again.json()).toEqual({ code: 'account_exists', mine: true, companyId });
  expect((await add('rep', { contactEmail: bob, companyId })).status()).toBe(403);
  expect(await leads()).toHaveLength(1);
});

test('an admin allows it, and the form adds a lead for the other contact', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  expect((await ctx.admin.put('/api/admin/settings', { data: { leadsPerAccount: 'many' } })).status()).toBe(200);

  await signInAndSettle(page, emails.rep, PASSWORD, '/sales');
  await gotoSettled(page, '/sales/board');
  await page.getByTestId('new-lead-button').click();
  const dialog = page.getByTestId('new-lead-dialog');
  await dialog.locator('#new-lead-name').fill(NAME);
  await dialog.locator('#new-lead-country').fill('DE');
  await dialog.locator('#new-lead-contact-name').fill('Bob Second');
  await dialog.locator('#new-lead-contact-email').fill(bob);
  await dialog.getByTestId('new-lead-submit').click();
  await dialog.getByTestId('new-lead-add-to-account').click();
  await dialog.getByTestId('new-lead-open-lead').click();
  await expect(page.getByTestId('sales-lead-contact-person')).toContainText(bob);

  const [one, two, ...rest] = await leads();
  expect(rest).toHaveLength(0);
  expect(one).toMatchObject({ contactId: null, status: 'ACTIVE' });
  expect(two).toMatchObject({ status: 'ACTIVE', contact: { name: 'Bob Second', email: bob }, mentee: { fullName: 'Bob Second' } });
  expect(await prisma.company.findUniqueOrThrow({ where: { id: companyId } })).toMatchObject({ contactName: 'Ada First', contactEmail: ada });
});

test('one person never gets two open leads, and a colleague’s account does not exist', async () => {
  for (const contactEmail of [ada, bob]) {
    const res = await add('rep', { contactEmail, companyId });
    expect(res.status()).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'contact_in_funnel', mine: true });
  }
  expect((await add('rep2', { contactEmail: `eve-${STAMP}@shop.example`, companyId })).status()).toBe(404);
  // Two clicks at once make one lead.
  const twice = await Promise.all([1, 2].map(() => add('rep', { contactName: 'Cem Third', contactEmail: `cem-${STAMP}@shop.example`, companyId })));
  expect(twice.map((r) => r.status()).sort()).toEqual([201, 409]);
  expect(await leads()).toHaveLength(3);
});

test('an account event moves the one trial among the leads, and nothing when none is', async ({ request }) => {
  const externalId = `ext-${STAMP}`;
  await prisma.company.update({ where: { id: companyId }, data: { externalId } });
  const send = async () => {
    const res = await request.post(`/api/integrations/${SLUG}/events`, {
      headers: { authorization: `Bearer ${key}` },
      data: {
        event_id: `evt-${crypto.randomBytes(6).toString('hex')}`,
        schema_version: 1,
        event_type: 'converted',
        occurred_at: new Date().toISOString(),
        external_id: externalId,
        contact: { first_name: 'Ada', last_name: 'First', email: ada, company_name: NAME },
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    return res.json();
  };
  const before = (await leads()).map((l) => l.pipelineStatus);
  expect(await send()).toMatchObject({ outcome: 'recorded' });
  expect((await leads()).map((l) => l.pipelineStatus)).toEqual(before);

  const bobLead = (await leads()).find((l) => l.contact?.email === bob)!;
  await prisma.mentorshipRelation.update({ where: { id: bobLead.id }, data: { pipelineStatus: 'TRIAL_ACTIVE', trialStartedAt: new Date() } });
  expect(await send()).toMatchObject({ outcome: 'applied', relationId: bobLead.id });
  const after = await leads();
  expect(after.find((l) => l.id === bobLead.id)!.pipelineStatus).not.toBe('TRIAL_ACTIVE');
  expect(after.filter((l) => l.id !== bobLead.id).map((l) => l.pipelineStatus)).toEqual([before[0], before[2]]);
});
