import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// An old bookmark, a cut link or a mistyped year must not end in a server error.

const PASSWORD = 'OddAddress123';
const HUGE = '99999999999999999999';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a list answers an impossible page, date and filter, and a form refuses a mistyped year', async ({ page }) => {
  const email = uniqueEmail('odd-admin');
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Odd ${stamp}`, slug: `odd-${stamp}` } });
  try {
    await seedUser(email, PASSWORD, 'ADMIN', 'Odd Admin', org.id);
    await signInAndSettle(page, email, PASSWORD, '/admin');
    const status = async (url: string) => (await page.request.get(url)).status();

    for (const path of ['users', 'mentors', 'mentorship', 'requisitions', 'offers', 'notifications', 'candidates', 'announcements', 'admin/weekly-reports', 'admin/activity', 'admin/audit', 'admin/skills', 'admin/health', 'admin/sla', 'admin/newsletters']) {
      expect(await status(`/api/${path}?page=${HUGE}`), path).toBe(200);
    }
    expect(await status('/api/admin/program-costs?from=2026-13-45')).toBe(200);
    expect(await status('/api/admin/placements?to=2026-13-45')).toBe(200);
    expect(await status('/api/admin/analytics/outcomes?from=2026-13-45')).toBe(400);
    expect(await status('/api/mentorship?status=NOPE')).toBe(400);
    expect(await status(`/api/candidates?graduationYear=${HUGE}`)).toBe(200);
    // The first visitors of a new organization all start its skill vocabulary.
    const first = await Promise.all(Array.from({ length: 6 }, () => status('/api/skills/suggest?q=rea')));
    expect(first).toEqual([200, 200, 200, 200, 200, 200]);

    const project = await page.request.post('/api/projects', { data: { name: 'Odd year', startDate: '20266-05-01' } });
    expect(project.status()).toBe(400);

    // A request the phone broke off half-way is refused, not a server error.
    for (const path of ['projects', 'companies', 'cohorts', 'invite', 'meetings', 'questions']) {
      const cut = await page.request.post(`/api/${path}`, { headers: { 'content-type': 'application/json' }, data: Buffer.from('{"name":"Ha') });
      expect(cut.status(), path).toBe(400);
    }
    expect((await page.request.post('/api/avatar', { headers: { 'content-type': 'application/json' }, data: Buffer.from('{') })).status()).toBe(400);

    // The field itself stops at four digits.
    await page.goto('/admin/audit');
    const from = page.getByTestId('audit-filter-from');
    await from.focus();
    await expect(from).toHaveAttribute('max', '9999-12-31');
    await expect(from).toHaveAttribute('min', '1900-01-01');
  } finally {
    await cleanupByEmail(email);
    await prisma.skillEdge.deleteMany({ where: { orgId: org.id } });
    await prisma.skillAlias.deleteMany({ where: { orgId: org.id } });
    await prisma.skill.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
