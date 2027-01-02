import { test, expect, type Page } from '@playwright/test';
import crypto from 'crypto';
import { prisma, cleanupByEmail, uniqueEmail, seedUser } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

/**
 * What an admin with less than the whole organization is shown: a line that
 * says what the account covers, no control or menu row that would be refused,
 * and a closed page that says it is closed. The refusals themselves are
 * observer-read-only.spec.ts and program-scoped-admin.spec.ts.
 */
const PASSWORD = 'TierScreens123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

/** Every /api request the page made that was refused. */
function refusals(page: Page): string[] {
  const out: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 403 && r.url().includes('/api/')) out.push(new URL(r.url()).pathname);
  });
  return out;
}

test('an observer and a scoped admin see only what their account can do', async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Tiers ${stamp}`, slug: `tiers-${stamp}` } });
  const cohort = await prisma.cohort.create({ data: { name: `Spring ${stamp}`, orgId: org.id } });
  const emails = ['ts-org', 'ts-obs', 'ts-prg'].map((p) => uniqueEmail(p).toLowerCase());
  const [full, observer, scoped] = [
    await seedUser(emails[0], PASSWORD, 'ADMIN', 'Full Admin', org.id),
    await seedUser(emails[1], PASSWORD, 'ADMIN', 'Observing Admin', org.id),
    await seedUser(emails[2], PASSWORD, 'ADMIN', 'Scoped Admin', org.id),
  ];
  await prisma.user.update({ where: { id: full.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: observer.id }, data: { adminLevel: 'OBSERVER' } });
  await prisma.user.update({ where: { id: scoped.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
  await prisma.adminScopeGrant.create({ data: { userId: scoped.id, orgId: org.id, cohortId: cohort.id, createdById: full.id } });
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage();
    await signInAndSettle(page, email, PASSWORD, '/admin');
    return page;
  };
  try {
    const admin = await open(emails[0]);
    await admin.goto('/admin/companies');
    await expect(admin.getByRole('button', { name: 'Add company' })).toBeVisible();
    await expect(admin.getByTestId('admin-tier-strip')).toHaveCount(0);
    await expect(admin.getByTestId('companies-export')).toBeVisible();

    const obs = await open(emails[1]);
    await obs.goto('/admin/companies');
    await expect(obs.getByTestId('admin-tier-strip')).toContainText('Read-only account');
    // An export is not a read (#4943): the route refuses it, so the page does not offer it.
    await expect(obs.getByTestId('companies-export')).toHaveCount(0);
    await expect(obs.getByRole('button', { name: 'Add company' })).toHaveCount(0);
    await expect(obs.locator('main a[href^="/api/admin/export"]')).toHaveCount(0);
    await admin.goto('/admin/audit');
    await expect(admin.getByTestId('audit-export')).toBeVisible();
    await obs.goto('/admin/audit');
    await expect(obs.getByTestId('audit-filter-from')).toBeVisible();
    await expect(obs.getByTestId('audit-export')).toHaveCount(0);
    await obs.goto('/admin/invitations');
    await expect(obs.locator('main h1')).toBeVisible();
    await expect(obs.locator('main a[href="/admin/invite"]')).toHaveCount(0);
    await expect(obs.getByTestId('invitations-export')).toHaveCount(0);
    expect((await obs.request.get('/api/admin/invitations')).status()).toBe(200);
    expect((await obs.request.get('/api/admin/invitations?format=csv')).status()).toBe(403);
    // A page that only writes is closed to them, and a list they read carries no controls.
    await obs.goto('/admin/email');
    await expect(obs.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(obs.locator('aside a[href="/admin/email"]')).toHaveCount(0);
    await admin.goto('/admin/meetings');
    await expect(admin.getByTestId('guest-email-input')).toBeVisible();
    await obs.goto('/admin/meetings');
    await expect(obs.getByTestId('meetings-list-card')).toBeVisible();
    await expect(obs.getByTestId('guest-email-input')).toHaveCount(0);
    await obs.goto('/admin/invite');
    await expect(obs.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(obs.locator('form')).toHaveCount(0);

    // What is left on a page they may read shows its value and takes no input (#4919).
    await admin.goto('/admin');
    await expect(admin.locator('main a[href="/admin/invite"]').first()).toBeVisible();
    await obs.goto('/admin');
    await expect(obs.locator('main a[href="/admin/candidates"]').first()).toBeVisible();
    await expect(obs.locator('main a[href="/admin/invite"]')).toHaveCount(0);
    for (const [path, field] of [['agreements', 'agreement-body-en'], ['safeguarding', 'safeguarding-keywords'], ['ai', 'ai-console-master']]) {
      await admin.goto(`/admin/${path}`);
      await expect(admin.getByTestId(field), path).toBeEnabled();
      await obs.goto(`/admin/${path}`);
      await expect(obs.getByTestId(field), path).toBeDisabled();
    }
    await admin.goto('/admin/users');
    await expect(admin.getByTestId(`bench-select-${observer.id}`)).toBeVisible();
    await obs.goto('/admin/users');
    await expect(obs.getByTestId(`user-row-${full.id}`)).toBeVisible();
    await expect(obs.locator('[data-testid^="bench-select-"]')).toHaveCount(0);

    const prg = await open(emails[2]);
    const refused = refusals(prg);
    await prg.goto('/admin/candidates');
    await expect(prg.getByTestId('admin-tier-strip')).toContainText(cohort.name);
    await expect(prg.locator('aside a[href="/admin/candidates"]').first()).toBeVisible();
    await expect(prg.locator('aside a[href="/admin/hiring"]')).toHaveCount(0);
    await expect(prg.locator('aside a[href="/admin/email"]')).toHaveCount(0);
    // A match can only be made inside its own programme, so the form asks for one (#4921).
    await prg.goto('/admin/mentorship');
    await prg.getByRole('button', { name: 'Assign mentorship' }).first().click();
    await expect(prg.getByTestId('assign-program')).toHaveValue(cohort.id);
    // A copy of a programme would belong to nobody who made it.
    await prg.goto('/admin/cohorts');
    await prg.getByTestId(`cohort-actions-${cohort.id}`).click();
    await expect(prg.getByTestId(`cohort-delete-${cohort.id}`)).toBeVisible();
    await expect(prg.getByTestId(`cohort-clone-${cohort.id}`)).toHaveCount(0);
    // The eligibility rules are the organization's: that page is closed to them (#4943).
    await expect(prg.locator('main a[href^="/admin/cohorts/eligibility"]')).toHaveCount(0);

    // Panels about the whole organization are left out, not shown as failed (#4919).
    for (const path of ['mentorship', 'analytics', 'analytics/report']) {
      await prg.goto(`/admin/${path}`);
      await prg.waitForLoadState('networkidle');
    }
    await expect(prg.getByTestId('report-surveys-error')).toHaveCount(0);
    await prg.goto('/admin/settings');
    await expect(prg.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(prg.getByTestId('load-error')).toHaveCount(0);
    await prg.waitForLoadState('networkidle');
    expect(refused).toEqual([]);

    // Before anything is assigned there is nothing to open, and the page says so.
    await prisma.adminScopeGrant.deleteMany({ where: { userId: scoped.id } });
    await prg.goto('/admin/candidates');
    await expect(prg.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(prg.getByTestId('admin-tier-strip')).toContainText('No cohort or company has been assigned');
  } finally {
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a record page shows an observer the values, not the controls', async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Record ${stamp}`, slug: `record-${stamp}` } });
  const emails = ['tr-org', 'tr-obs', 'tr-mentor', 'tr-mentee', 'tr-prg'].map((p) => uniqueEmail(p).toLowerCase());
  const full = await seedUser(emails[0], PASSWORD, 'ADMIN', 'Full Admin', org.id);
  const observer = await seedUser(emails[1], PASSWORD, 'ADMIN', 'Observing Admin', org.id);
  const mentor = await seedUser(emails[2], PASSWORD, 'MENTOR', 'Record Mentor', org.id);
  const mentee = await seedUser(emails[3], PASSWORD, 'MENTEE', 'Record Mentee', org.id);
  await prisma.user.update({ where: { id: full.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: observer.id }, data: { adminLevel: 'OBSERVER' } });
  const scoped = await seedUser(emails[4], PASSWORD, 'ADMIN', 'Scoped Admin', org.id);
  await prisma.user.update({ where: { id: scoped.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
  const cohort = await prisma.cohort.create({ data: { name: `Record ${stamp}`, orgId: org.id } });
  await prisma.adminScopeGrant.create({ data: { userId: scoped.id, orgId: org.id, cohortId: cohort.id, createdById: full.id } });
  const company = await prisma.company.create({ data: { name: `Record Co ${stamp}`, orgId: org.id } });
  const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, orgId: org.id, cohortId: cohort.id, status: 'ACTIVE' } });
  const goal = await prisma.goal.create({ data: { relationId: relation.id, title: 'Read the handbook', createdByRole: 'MENTOR', createdById: mentor.id } });
  const form = await prisma.formDefinition.create({ data: { orgId: org.id, key: `tier-${stamp}`, version: 1, audience: 'MENTEE', surface: 'PROFILE', fields: { create: [{ key: 'city', type: 'TEXT', labels: { en: 'City', tr: 'City', de: 'City' } }] } } });
  const controls = ['stage-select', 'referrer-select', 'tag-editor-select', 'assign-todo-input', 'follow-up-add', 'offer-create-button', 'relation-cadence-interval', 'quick-login-as', 'start-meeting-candidate'];
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage();
    await signInAndSettle(page, email, PASSWORD, '/admin');
    return page;
  };
  try {
    const admin = await open(emails[0]);
    await admin.goto(`/admin/candidates/${mentee.id}`);
    await expect(admin.getByTestId(`goal-${goal.id}`)).toContainText('Read the handbook');
    await admin.getByTestId('user-more-actions').click();
    for (const id of controls) await expect(admin.getByTestId(id), id).toBeVisible();

    const obs = await open(emails[1]);
    const refused = refusals(obs);
    await obs.goto(`/admin/candidates/${mentee.id}`);
    await expect(obs.getByTestId('relation-facts')).toBeVisible();
    await expect(obs.getByTestId(`goal-${goal.id}`)).toContainText('Read the handbook');
    await expect(obs.getByTestId('relation-cadence')).toBeVisible();
    await obs.getByTestId('user-more-actions').click();
    for (const id of controls) await expect(obs.getByTestId(id), id).toHaveCount(0);

    // An editor page keeps its values readable and takes no input.
    await obs.goto(`/admin/forms/${form.id}`);
    await expect(obs.getByTestId('builder-key-0')).toHaveValue('city');
    await expect(obs.getByTestId('builder-key-0')).toBeDisabled();
    await expect(obs.getByTestId('builder-save')).toHaveCount(0);
    await obs.goto(`/admin/companies/${company.id}`);
    await expect(obs.getByTestId('company-detail-permission')).toBeVisible();
    await expect(obs.locator('main form')).toHaveCount(0);
    await admin.goto(`/admin/companies/${company.id}`);
    await expect(admin.locator('main form').first()).toBeVisible();
    await obs.waitForLoadState('networkidle');
    expect(refused).toEqual([]);

    // A program admin works on the record, without the panels that read the whole organization.
    const prg = await open(emails[4]);
    const prgRefused = refusals(prg);
    await prg.goto(`/admin/candidates/${mentee.id}`);
    await expect(prg.getByTestId('stage-select')).toBeVisible();
    await expect(prg.getByTestId('assign-todo-input')).toBeVisible();
    await expect(prg.getByTestId('offer-management-panel')).toHaveCount(0);
    await prg.waitForLoadState('networkidle');
    expect(prgRefused).toEqual([]);
  } finally {
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.formDefinition.deleteMany({ where: { orgId: org.id } });
    for (const e of [emails[3], emails[4], emails[2], emails[1], emails[0]]) await cleanupByEmail(e);
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
