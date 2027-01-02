import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// The companies list says when a company was last in contact, over all its
// records, and can be narrowed to the quiet ones (#4967).

const DAY = 24 * 60 * 60 * 1000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a company is quiet only when none of its records had contact', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `CoQuiet ${stamp}`, slug: `coquiet-${stamp}` } });
  const emails = ['admin', 'rep', 'a', 'b', 'c'].map((n) => uniqueEmail(`coq-${n}`));
  await seedUser(emails[0], 'CoQuiet123', 'ADMIN', 'Quiet Admin', org.id);
  const rep = await seedUser(emails[1], 'CoQuiet123', 'MENTOR', 'Quiet Rep', org.id);
  const leads = [];
  for (const e of emails.slice(2)) leads.push(await seedUser(e, 'CoQuiet123', 'MENTEE', 'Quiet Lead', org.id));
  const [quiet, active, empty] = await Promise.all(
    ['Quiet', 'Active', 'Empty'].map((n) => prisma.company.create({ data: { orgId: org.id, name: `${n} ${stamp}` } })),
  );
  const startDate = new Date(Date.now() - 60 * DAY);
  const open = (companyId: string, menteeId: string) =>
    prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: rep.id, menteeId, companyId, startDate } });
  await open(quiet.id, leads[0].id);
  // One silent record beside one that was spoken to: the company is not quiet.
  await open(active.id, leads[1].id);
  const spoken = await open(active.id, leads[2].id);
  await prisma.interactionLog.create({ data: { relationId: spoken.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - 2 * DAY) } });

  try {
    await signInAndSettle(page, emails[0], 'CoQuiet123', '/admin');
    await page.goto('/admin/companies');
    await expect(page.getByTestId(`company-last-contact-${active.id}`).locator('time')).toBeVisible();
    await expect(page.getByTestId(`company-last-contact-${quiet.id}`).locator('time')).toHaveCount(0);
    await expect(page.getByTestId(`company-last-contact-${empty.id}`)).toHaveCount(0);

    await page.getByTestId('companies-contact-filter').selectOption('quiet');
    await expect(page.getByTestId(`company-detail-link-${active.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`company-detail-link-${quiet.id}`)).toBeVisible();
    await expect(page.getByTestId(`company-detail-link-${empty.id}`)).toHaveCount(0);

    // A plain note on the company is no contact; a call with it is, and ends the quiet.
    await page.goto(`/admin/companies/${quiet.id}`);
    for (const [kind, text] of [['NOTE', 'Pays late'], ['CALL', 'Wants two more people']]) {
      await page.getByTestId('account-note-kind').selectOption(kind);
      await page.getByTestId('account-note-body').fill(text);
      await page.getByTestId('account-note-save').click();
      await expect(page.getByTestId('account-notes-list')).toContainText(text);
      const { companies: list } = await (await page.request.get('/api/companies?contact=quiet')).json();
      expect(list.map((c: { id: string }) => c.id)).toEqual(kind === 'NOTE' ? [quiet.id] : []);
    }
    await page.goto('/admin/companies');
    await expect(page.getByTestId(`company-last-contact-${quiet.id}`).locator('time')).toBeVisible();
    // Outside a sales product the notes are the administrators' own.
    const mentors = await (await page.context().browser()!.newContext()).newPage();
    await signInAndSettle(mentors, emails[1], 'CoQuiet123', '/mentor');
    expect((await mentors.request.post(`/api/companies/${quiet.id}/notes`, { data: { body: 'planted' } })).status()).toBe(403);
    await mentors.context().close();

    // The company's own account is not told when its candidates were spoken to.
    const ctx = await page.context().browser()!.newContext();
    const other = await ctx.newPage();
    await prisma.user.update({ where: { id: rep.id }, data: { role: 'COMPANY', companyId: active.id } });
    await signInAndSettle(other, emails[1], 'CoQuiet123', '/company');
    const { companies } = await (await other.request.get('/api/companies')).json();
    expect(companies.map((c: { id: string; lastContactAt: string | null }) => [c.id, c.lastContactAt])).toEqual([[active.id, null]]);
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: org.id } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.company.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const e of emails) await cleanupByEmail(e);
    await prisma.setting.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
