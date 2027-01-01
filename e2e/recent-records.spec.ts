import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, asHost, MARKETING_HOST } from './helpers/auth';

// The empty search box lists the records this browser opened last. It keeps ids
// only: the names, and what may be shown at all, come from the server.

const PW = 'RecentPass123!';

test.afterAll(async () => { await prisma.$disconnect(); });

test('an admin finds the person and the company they just had open', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const admin = uniqueEmail(`recent-admin-${stamp}`);
  const person = await seedUser(uniqueEmail(`recent-person-${stamp}`), 'x', 'MENTEE', `Recent Person ${stamp}`);
  const outsider = await seedUser(uniqueEmail(`recent-out-${stamp}`), 'x', 'MENTEE', `Recent Outsider ${stamp}`);
  const other = await prisma.organization.create({ data: { name: `Recent ${stamp}`, slug: `recent-${stamp}` } });
  await prisma.user.update({ where: { id: outsider.id }, data: { orgId: other.id } });
  const company = await prisma.company.create({ data: { name: `Recent Company ${stamp}` } });
  await seedUser(admin, PW, 'ADMIN', 'Recent Admin');
  try {
    await signInAndSettle(page, admin, PW, '/admin');
    const input = page.getByTestId('global-search-input');
    // Nothing opened yet: entering the box shows nothing.
    await input.click();
    await expect(page.getByTestId('global-search-panel')).toHaveCount(0);

    await page.goto(`/admin/candidates/${person.id}`);
    await expect(page.getByRole('heading', { name: `Recent Person ${stamp}` }).first()).toBeVisible();
    await page.goto(`/admin/companies/${company.id}`);
    await expect(page.getByRole('heading', { name: `Recent Company ${stamp}` }).first()).toBeVisible();
    await page.goto('/admin/tags');

    await input.click();
    const list = page.getByTestId('global-search-listbox');
    await expect(list.getByRole('option')).toHaveCount(2);
    await expect(list.getByRole('option').first()).toContainText(`Recent Company ${stamp}`);
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    await page.waitForURL((u) => u.pathname === `/admin/candidates/${person.id}`);

    // The command palette starts with them too, without the record on screen.
    // A fresh page: the shortcut is not taken from a field somebody types in.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-shortcuts', 'ready');
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId(`command-palette-option-recent-company-${company.id}`)).toContainText(`Recent Company ${stamp}`);
    await expect(page.getByTestId(`command-palette-option-recent-person-${person.id}`)).toHaveCount(0);
    await page.getByTestId('command-palette-input').fill('tag');
    await expect(page.getByTestId(`command-palette-option-recent-company-${company.id}`)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The browser holds no name, and another organization's id brings none back.
    const kept = await page.evaluate(() => localStorage.getItem('recent-records'));
    expect(kept).toContain(`person:${person.id}`);
    expect(kept).not.toContain('Recent Person');
    const asked = await page.request.get(`/api/search/recent?refs=person:${outsider.id},person:${person.id}`);
    expect((await asked.json()).recent.map((r: { ref: string }) => r.ref)).toEqual([`person:${person.id}`]);

    await page.getByTestId('account-menu-button').filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL((u) => u.pathname.startsWith('/auth/signin'));
    expect(await page.evaluate(() => localStorage.getItem('recent-records'))).toBeNull();
  } finally {
    for (const email of [person.email, outsider.email, admin]) await cleanupByEmail(email);
    await prisma.company.deleteMany({ where: { id: company.id } });
    await prisma.organization.deleteMany({ where: { id: other.id } });
  }
});

test('a sales rep gets their own leads and accounts back, not a colleague’s', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const org = await prisma.organization.create({ data: { name: `RecentM ${stamp}`, slug: `recentm-${stamp}`, vertical: 'MARKETING' } });
  await prisma.setting.create({ data: { orgId: org.id, key: 'salesTeamBookForReps', value: 'false' } });
  const make = async (tag: string, role: 'MENTOR' | 'MENTEE') => {
    const u = await seedUser(uniqueEmail(`recentm-${tag}-${stamp}`), PW, role, `Recent ${tag} ${stamp}`);
    await prisma.user.update({ where: { id: u.id }, data: { orgId: org.id } });
    return u;
  };
  const [rep, colleague, lead, theirLead] = [await make('Rep', 'MENTOR'), await make('Colleague', 'MENTOR'), await make('Lead', 'MENTEE'), await make('Theirs', 'MENTEE')];
  const company = await prisma.company.create({ data: { orgId: org.id, name: `Recent Account ${stamp}` } });
  const record = (mentorId: string, menteeId: string, companyId?: string) =>
    prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId, menteeId, companyId, pipelineStatus: 'LEAD_NEW' } });
  const mine = await record(rep.id, lead.id, company.id);
  const theirs = await record(colleague.id, theirLead.id);
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, rep.email, PW, '/sales');
    const res = await page.request.get(`/api/search/recent?surface=sales&refs=relation:${theirs.id},company:${company.id},relation:${mine.id}`);
    expect((await res.json()).recent.map((r: { href: string }) => r.href)).toEqual([`/sales/accounts/${company.id}`, `/sales/leads/${mine.id}`]);
  } finally {
    for (const u of [lead, theirLead, rep, colleague]) await cleanupByEmail(u.email);
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.setting.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
