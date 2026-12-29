import crypto from 'crypto';
import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// #4273: the lead list's selection bar — one follow-up day or one new owner for
// the ticked leads. What it must never do: write a lead that is not the
// caller's, hide a lead it left out, or tell the recipient once per lead.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'SalesRep123!';
const STAMP = crypto.randomUUID().slice(0, 13);
const emails: string[] = [];
const ids: Record<string, string> = {};
const mail: Record<string, string> = {};
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function person(key: string, role: 'MENTOR' | 'MENTEE', orgId: string) {
  const email = uniqueEmail(`bulk-${key}-${STAMP}`);
  emails.push(email);
  mail[key] = email;
  ids[key] = (await seedUser(email, PASSWORD, role, `Bulk ${key} ${STAMP}`, orgId)).id;
  return ids[key];
}

test.beforeAll(async () => {
  const org = await prisma.organization.create({ data: { name: `Bulk ${STAMP}`, slug: `bulk-${STAMP}`, vertical: 'MARKETING' } });
  ids.org = org.id;
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  await prisma.setting.create({ data: { orgId: org.id, key: 'salesTeamBookForReps', value: 'true' } });
  await person('rep', 'MENTOR', org.id);
  await person('colleague', 'MENTOR', org.id);
  const lead = async (key: string, owner: string, data: Record<string, unknown> = {}) => {
    ids[`rel-${key}`] = (
      await prisma.mentorshipRelation.create({
        data: { orgId: org.id, mentorId: ids[owner], menteeId: await person(`lead-${key}`, 'MENTEE', org.id), pipelineStatus: 'LEAD_NEW', ...data },
      })
    ).id;
  };
  await lead('noted', 'rep', { nextActionAt: new Date(`${dayFromNow(-3)}T00:00:00Z`), nextActionNote: 'Send the brochure', nextActionType: 'other' });
  await lead('bare', 'rep');
  await lead('third', 'rep');
  await lead('theirs', 'colleague');
});

test.afterAll(async () => {
  const users = Object.entries(ids).filter(([k]) => k !== 'org' && !k.startsWith('rel-')).map(([, v]) => v);
  await prisma.notification.deleteMany({ where: { userId: { in: users } } }).catch(() => {});
  await prisma.notificationDelivery.deleteMany({ where: { userId: { in: users } } }).catch(() => {});
  await prisma.activityLog.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  for (const email of emails) await cleanupByEmail(email);
  await prisma.setting.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.pipelineStage.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: ids.org } }).catch(() => {});
  await prisma.$disconnect();
});

async function openList(page: Page, query = '') {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/leads${query}`);
}
const row = (key: string) => prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids[`rel-${key}`] } });
const box = (page: Page, key: string) => page.getByTestId(`sales-leads-select-${ids[`rel-${key}`]}`);

test('one day for two leads: each keeps its own words, and both get their history line', async ({ page }) => {
  await openList(page);
  await expect(page.getByTestId('sales-leads-bulk-bar')).toHaveCount(0);
  await box(page, 'noted').check();
  await box(page, 'bare').check();
  await expect(page.getByTestId('sales-leads-bulk-bar')).toContainText('2 selected');

  await page.getByTestId('sales-leads-bulk-follow-up').click();
  const day = dayFromNow(9);
  await page.getByTestId('lead-bulk-date').fill(day);
  await page.getByTestId('lead-bulk-confirm').click();
  await expect(page.getByTestId('lead-bulk-dialog')).toHaveCount(0);
  await expect(page.getByTestId('sales-leads-bulk-bar')).toHaveCount(0);

  const noted = await row('noted');
  expect(noted.nextActionAt?.toISOString().slice(0, 10)).toBe(day);
  expect(noted.nextActionNote).toBe('Send the brochure');
  expect(noted.nextActionType).toBe('other');
  expect((await row('bare')).nextActionAt?.toISOString().slice(0, 10)).toBe(day);
  expect((await row('third')).nextActionAt).toBeNull();
  const events = await prisma.followUpEvent.findMany({ where: { relationId: { in: [noted.id, ids['rel-bare']] } }, select: { kind: true } });
  expect(events.map((e) => e.kind).sort()).toEqual(['ASSIGNED', 'CHANGED']);
});

test('a colleague’s lead has no box in the team list, and the route leaves it out by name', async ({ page }) => {
  await openList(page, '?scope=team');
  await expect(page.getByTestId(`sales-leads-row-${ids['rel-theirs']}`)).toBeVisible();
  await expect(box(page, 'theirs')).toHaveCount(0);

  const send = (data: Record<string, unknown>) => page.request.post('/api/sales/leads/bulk', { data });
  const res = await send({ op: 'followUp', ids: [ids['rel-theirs'], ids['rel-third']], dueOn: dayFromNow(2) });
  expect(await res.json()).toEqual({ done: [ids['rel-third']], skipped: [{ id: ids['rel-theirs'], code: 'missing' }] });
  expect((await row('theirs')).nextActionAt).toBeNull();
  // Same answer for the hand-off, and for a request with no day or too many leads.
  const taken = await send({ op: 'handOff', ids: [ids['rel-theirs']], toUserId: ids.rep, action: 'call', note: 'mine now' });
  expect((await taken.json()).skipped).toEqual([{ id: ids['rel-theirs'], code: 'missing' }]);
  expect((await row('theirs')).mentorId).toBe(ids.colleague);
  expect((await send({ op: 'followUp', ids: [ids['rel-third']], dueOn: null })).status()).toBe(400);
  expect((await send({ op: 'followUp', ids: Array.from({ length: 51 }, (_, i) => `x${i}`), dueOn: dayFromNow(1) })).status()).toBe(400);
});

test('handing over three leads tells the colleague once; one that cannot go stays ticked with its reason', async ({ page }) => {
  await openList(page);
  await page.getByTestId('sales-leads-select-all').check();
  await expect(page.getByTestId('sales-leads-bulk-bar')).toContainText('3 selected');
  // One of them loses its follow-up meanwhile: there is nothing to keep.
  await prisma.mentorshipRelation.update({ where: { id: ids['rel-third'] }, data: { nextActionAt: null, nextActionNote: null } });
  await page.getByTestId('sales-leads-bulk-hand-off').click();
  await expect(page.getByTestId('lead-bulk-confirm')).toBeDisabled();
  await page.getByTestId('lead-bulk-recipient').selectOption(ids.colleague);
  await page.getByTestId('lead-bulk-confirm').click();

  await expect(page.getByTestId('lead-bulk-error')).toContainText(`Bulk lead-third ${STAMP}: This lead has no follow-up to keep.`);
  await expect(page.getByTestId('sales-leads-bulk-bar')).toContainText('1 selected');
  // With a new step it goes too.
  await page.getByTestId('lead-bulk-new').check();
  await page.getByTestId('lead-bulk-note').fill('Ask for the budget');
  await page.getByTestId('lead-bulk-confirm').click();
  await expect(page.getByTestId('lead-bulk-dialog')).toHaveCount(0);
  await expect(page.getByTestId('sales-leads-empty')).toBeVisible();

  const now = await prisma.mentorshipRelation.findMany({ where: { orgId: ids.org, status: 'ACTIVE' }, select: { mentorId: true } });
  expect(now.every((r) => r.mentorId === ids.colleague)).toBe(true);
  // Two actions, two bells and two mails, for three leads.
  const bells = await prisma.notification.findMany({ where: { userId: ids.colleague, type: 'lead.handedOff' }, orderBy: { createdAt: 'asc' } });
  expect(bells).toHaveLength(2);
  expect(bells[0].link).toBe('/sales/leads');
  const said = bells[0].params as { menteeName: string; action: string };
  expect(said.menteeName).toContain('lead-noted');
  expect(said.menteeName).toContain('lead-bare');
  expect(said.action).toBe("each lead's own follow-up");
  expect(bells[1].link).toMatch(/^\/sales\/leads\/.+/);
  expect(await prisma.notificationDelivery.count({ where: { userId: ids.colleague, eventKey: 'lead.handedOff', channel: 'email' } })).toBe(2);
});

test('the bar and the boxes fit a 320 px phone', async ({ page }) => {
  await prisma.mentorshipRelation.updateMany({ where: { id: ids['rel-theirs'] }, data: { mentorId: ids.rep } });
  await page.setViewportSize({ width: 320, height: 700 });
  await openList(page);
  await box(page, 'theirs').check();
  await expect(page.getByTestId('sales-leads-bulk-bar')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
