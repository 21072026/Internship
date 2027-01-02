import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a mentor can create and see a project they own', async ({ page }) => {
  const email = uniqueEmail('proj-mentor');
  const mentor = await seedUser(email, 'MentorPass123', 'MENTOR', 'Proj Mentor');
  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'MentorPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });

    await page.goto('/mentor/projects');
    // Card-first screen (#615): no form on load; it opens via "Add project".
    await expect(page.getByTestId('add-project')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel(/^Name/)).toHaveCount(0);
    await page.getByTestId('add-project').click();
    await page.getByLabel(/^Name/).fill('Community Bot');
    await page.getByLabel(/Technologies/).fill('Python, Docker');
    const done = page.waitForResponse((r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create' }).click();
    await done;

    await expect(page.getByText('Community Bot')).toBeVisible({ timeout: 10_000 });
    const proj = await prisma.project.findFirst({ where: { ownerUserId: mentor.id } });
    expect(proj?.ownerType).toBe('MENTOR');
    // Two technologies, although nothing but Create was pressed after typing them.
    expect(proj?.technologies).toEqual(['Python', 'Docker']);
  } finally {
    await prisma.project.deleteMany({ where: { ownerUserId: mentor.id } });
    await cleanupByEmail(email);
  }
});

test('a project requires a valid owner (no orphans)', async ({ page }) => {
  const adminEmail = uniqueEmail('proj-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Proj Admin');
  const company = await prisma.company.create({ data: { name: 'Proj Co' } });
  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // COMPANY owner without a company id → rejected.
    const bad = await page.request.post('/api/projects', { data: { name: 'Orphan', ownerType: 'COMPANY' } });
    expect(bad.status()).toBe(400);

    // With a real company → created and owned by it.
    const ok = await page.request.post('/api/projects', { data: { name: 'Co Project', ownerType: 'COMPANY', ownerCompanyId: company.id } });
    expect(ok.status()).toBe(201);
    const proj = await prisma.project.findFirst({ where: { ownerCompanyId: company.id } });
    expect(proj?.ownerType).toBe('COMPANY');
  } finally {
    await prisma.project.deleteMany({ where: { ownerCompanyId: company.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
    await cleanupByEmail(adminEmail);
  }
});

test('a second round of a project starts as a copy of the first', async ({ page }) => {
  const email = uniqueEmail('proj-copy');
  const mentor = await seedUser(email, 'MentorPass123', 'MENTOR', 'Copy Mentor');
  const stranger = await seedUser(uniqueEmail('proj-copy-other'), 'MentorPass123', 'MENTOR', 'Other Mentor');
  try {
    const first = await prisma.project.create({
      data: {
        name: `Shop ${mentor.id}`, description: 'A small shop', technologies: ['React'], repoUrl: 'https://example.test/repo', isPublic: true,
        endDate: new Date('2036-01-31'), ownerType: 'MENTOR', ownerUserId: mentor.id, members: { create: { userId: mentor.id, role: 'OWNER' } },
        taskTemplates: { create: [{ title: 'Write the readme' }, { title: 'Old goal', archivedAt: new Date() }] },
      },
    });
    const foreign = await prisma.project.create({ data: { name: `Foreign ${mentor.id}`, ownerType: 'MENTOR', ownerUserId: stranger.id } });
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'MentorPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });
    await page.goto('/mentor/projects');
    await page.getByTestId(`project-copy-${first.id}`).click();
    await expect(page.getByTestId('project-copy-hint')).toBeVisible();
    await expect(page.getByLabel(/^Name/)).toHaveValue(`Shop ${mentor.id} (copy)`);
    await page.getByLabel(/^Name/).fill(`Shop two ${mentor.id}`);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('project-form')).toHaveCount(0);
    const second = await prisma.project.findFirstOrThrow({ where: { name: `Shop two ${mentor.id}` }, include: { taskTemplates: true } });
    expect(second).toMatchObject({ description: 'A small shop', technologies: ['React'], repoUrl: null, isPublic: false, endDate: null, ownerUserId: mentor.id });
    expect(second.taskTemplates.map((row) => row.title)).toEqual(['Write the readme']);
    // Made while a search is open, a new project still shows in the list.
    await page.getByTestId('projects-search').fill('Shop two');
    await page.getByTestId(`project-copy-${second.id}`).click();
    await page.getByLabel(/^Name/).fill(`Third ${mentor.id}`);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByTestId('projects-search')).toHaveValue('');
    await expect(page.getByText(`Third ${mentor.id}`, { exact: true }).first()).toBeVisible();
    // Somebody else's project is not a source.
    const res = await page.request.post('/api/projects', { data: { name: 'Taken', copyFrom: foreign.id } });
    expect(res.status()).toBe(404);
  } finally {
    await prisma.project.deleteMany({ where: { ownerUserId: { in: [mentor.id, stranger.id] } } });
    await cleanupByEmail(email);
    await cleanupByEmail(stranger.email);
  }
});

test('the project list is narrowed by status and searched', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Projects ${stamp}`, slug: `projects-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('proj-filter');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Filter Admin', org.id);
  const asker = await seedUser(uniqueEmail('proj-asker'), 'AdminPass123', 'MENTEE', 'Filter Asker', org.id);
  const project = (name: string, status: 'ACTIVE' | 'COMPLETED', technologies: string[]) =>
    prisma.project.create({ data: { orgId: org.id, name, status, technologies, ownerType: 'ADMIN', ownerUserId: admin.id } });
  await project('Shop front', 'ACTIVE', ['React']);
  const bot = await project('Chat helper', 'ACTIVE', ['Python']);
  await project('Old site', 'COMPLETED', ['PHP']);
  // Its last day is long over and nobody closed it.
  const late = await project('Wiki', 'ACTIVE', ['Go']);
  await prisma.project.updateMany({ where: { orgId: org.id, name: { in: ['Wiki', 'Old site'] } }, data: { endDate: new Date('2026-03-31T00:00:00Z') } });
  await prisma.projectJoinRequest.create({ data: { projectId: bot.id, userId: asker.id } });
  const cards = page.getByTestId('project-card');
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    // The dashboard names what waits, and opens the list narrowed to it.
    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-join-requests')).toContainText('1');
    await page.getByTestId('dashboard-join-requests').click();
    await expect(page).toHaveURL(/status=REQUESTS/);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Chat helper');

    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-projects-past-end')).toContainText('1');
    await page.getByTestId('dashboard-projects-past-end').click();
    await expect(page).toHaveURL(/status=PAST_END/);
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Wiki');
    await expect(cards.getByTestId('project-past-end')).toBeVisible();
    // A new last day takes it off both.
    await prisma.project.update({ where: { id: late.id }, data: { endDate: new Date('2036-03-31T00:00:00Z') } });
    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-join-requests')).toBeVisible();
    await expect(page.getByTestId('dashboard-projects-past-end')).toHaveCount(0);

    await page.goto('/admin/projects');
    await expect(cards).toHaveCount(4);
    await expect(page.getByTestId('projects-status-active')).toHaveText('Active: 3');
    await expect(page.getByTestId('projects-status-draft')).toHaveCount(0);

    await page.getByTestId('projects-status-completed').click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Old site');
    await expect(page).toHaveURL(/status=COMPLETED/);

    await page.getByTestId('projects-status-requests').click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Chat helper');

    await page.getByTestId('projects-status-all').click();
    await page.getByTestId('projects-search').fill('react');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Shop front');
    await page.getByTestId('projects-search').fill('cobol');
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();

    // Whoever asked to join hears the decision on the bell and by mail.
    const waiting = await prisma.projectJoinRequest.findFirstOrThrow({ where: { projectId: bot.id } });
    const decided = await page.request.patch(`/api/projects/${bot.id}/join-requests`, { data: { requestId: waiting.id, decision: 'APPROVED' } });
    expect(decided.status()).toBe(200);
    const told = await prisma.notificationDelivery.findMany({ where: { userId: asker.id, eventKey: 'project.joinApproved' } });
    expect(told.map((d) => d.channel).sort()).toEqual(['email', 'inApp']);
  } finally {
    await prisma.project.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await cleanupByEmail(asker.email);
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
