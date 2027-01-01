import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// Rows written in the same instant (an import, a bulk stage move) have nothing but
// their id to keep them in order: without it a page repeats one and loses another.

const PASSWORD = 'PageTies123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('companies and automation runs of one instant each appear once over the pages', async ({ page }) => {
  const email = uniqueEmail('ties-admin');
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Ties ${stamp}`, slug: `ties-${stamp}` } });
  const at = new Date(Date.now() - 60_000);
  try {
    await seedUser(email, PASSWORD, 'ADMIN', 'Ties Admin', org.id);
    await prisma.company.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ orgId: org.id, name: `Tied ${i}`, createdAt: at })) });
    const rule = await prisma.automationRule.create({ data: { orgId: org.id, name: 'Tied rule', trigger: 'ENTER', stageKey: 'HIRED_660', conditions: [], actions: [] } });
    await prisma.automationRun.createMany({
      data: Array.from({ length: 70 }, (_, i) => ({ orgId: org.id, ruleId: rule.id, eventId: `tie-${stamp}-${i}`, relationId: `gone-${i}`, fromStage: 'HIREABLE_600', toStage: 'HIRED_660', status: 'DONE', results: [], createdAt: at })),
    });
    await signInAndSettle(page, email, PASSWORD, '/admin');

    const companies: string[] = [];
    for (let n = 1; n <= 3; n++) {
      const body = await (await page.request.get(`/api/companies?sort=created&page=${n}&pageSize=10`)).json();
      companies.push(...body.companies.map((c: { id: string }) => c.id));
    }
    expect(companies).toHaveLength(30);
    expect(new Set(companies).size).toBe(30);
    expect(companies).toEqual([...companies].sort());

    const runs: string[] = [];
    let before: string | null = null;
    do {
      const body: { runs: { id: string }[]; nextBefore: string | null } = await (await page.request.get(`/api/admin/automations/runs${before ? `?before=${before}` : ''}`)).json();
      runs.push(...body.runs.map((r) => r.id));
      before = body.nextBefore;
    } while (before && runs.length < 200);
    expect(runs).toHaveLength(70);
    expect(new Set(runs).size).toBe(70);
  } finally {
    await prisma.automationRule.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
