import { test, expect } from '@playwright/test';
import { prisma, setOrgFeature } from './helpers/db';
import { seedTwoTenants, signInAsTenantActor, type TwoTenants } from './helpers/tenants';
import { IMPORTED_NO_LOGIN_PASSWORD } from '../src/lib/menteeAccount';

/**
 * The files an admin downloads say what the screen says: the lead's real
 * address in the order of the list, readable values instead of codes, and a
 * two-factor report about people who can sign in.
 * Tenant A sells (MARKETING), tenant B runs an internship programme.
 */

let tenants: TwoTenants;
const stamp = `${Date.now()}`;
const standIn = (i: number) => `mentee.export.${stamp}${i}@import.local`;
const real = (i: number) => `buyer-${i}-${stamp}@acme.example`;

test.beforeAll(async () => {
  tenants = await seedTwoTenants({ verticalA: 'MARKETING', verticalB: 'INTERNSHIP' });
  const orgId = tenants.orgA.org.id;
  for (const id of [orgId, tenants.orgB.org.id]) await setOrgFeature(id, 'REPORT_EXPORT', true);
  for (const i of [1, 2]) {
    const company = await prisma.company.create({ data: { orgId, name: `Export Account ${i} ${stamp}`, contactEmail: real(i) } });
    const lead = await prisma.user.create({
      data: {
        orgId, email: standIn(i), password: IMPORTED_NO_LOGIN_PASSWORD, role: 'MENTEE', skills: [], companyId: company.id,
        fullName: `Export Lead ${i} ${stamp}`, createdAt: new Date(Date.UTC(2026, 0, i)),
      },
    });
    if (i === 1) {
      await prisma.mentorshipRelation.create({
        data: {
          orgId, menteeId: lead.id, mentorId: tenants.orgA.mentor.id, companyId: company.id,
          nextActionAt: new Date('2036-02-02T00:00:00Z'), nextActionNote: 'Call back',
          value: { create: { orgId, valueMinor: 125050, expectedCloseOn: new Date('2036-03-31T00:00:00Z') } },
        },
      });
    }
  }
});

test.afterAll(async () => {
  await prisma.mentorshipRelation.deleteMany({ where: { mentee: { email: { in: [standIn(1), standIn(2)] } } } });
  await prisma.user.deleteMany({ where: { email: { in: [standIn(1), standIn(2)] } } });
  await prisma.company.deleteMany({ where: { name: { in: [1, 2].map((i) => `Export Account ${i} ${stamp}`) } } });
  await tenants?.cleanup();
  await prisma.$disconnect();
});

test('the lead file has the real address, the order of the list and no study columns', async ({ page }) => {
  await signInAsTenantActor(page, tenants.orgA.admin);
  const file = async (sort: string) => {
    const res = await page.request.get(`/api/admin/export/candidates?search=${stamp}&sort=${sort}`);
    expect(res.status()).toBe(200);
    return (await res.json()).sheets[0] as { name: string; columns: string[]; rows: string[][] };
  };
  const oldest = await file('oldest');
  expect(oldest.name).toBe('Leads');
  expect(oldest.columns).toEqual(['Name', 'Email', 'Phone', 'WhatsApp', 'City', 'Stage', 'Account', 'Rep', 'Estimated monthly value', 'Currency', 'Expected close', 'Source', 'Tags', 'Added', 'Follow-up', 'Follow-up note', 'Last contact (UTC)']);
  const first = Object.fromEntries(oldest.columns.map((c, i) => [c, oldest.rows.find((r) => r[1] === real(1))![i]]));
  expect(first).toMatchObject({ 'Estimated monthly value': 1250.5, Currency: 'EUR', 'Expected close': '2036-03-31', Added: '2026-01-01', 'Follow-up': '2036-02-02', 'Follow-up note': 'Call back' });
  const addresses = (rows: string[][]) => rows.map((r) => r[1]).filter((a) => a.startsWith('buyer-') || a.endsWith('@import.local'));
  expect(addresses(oldest.rows)).toEqual([real(1), real(2)]);
  expect(addresses((await file('newest')).rows)).toEqual([real(2), real(1)]);

  // The screen asks for the file in the order it shows.
  await page.goto('/admin/candidates?sort=oldest');
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.url().includes('/api/admin/export/candidates')),
    page.getByRole('button', { name: 'Export Excel' }).click(),
  ]);
  expect(new URL(request.url()).searchParams.get('sort')).toBe('oldest');
});

test('leads are not counted as accounts without two-factor', async ({ page }) => {
  await signInAsTenantActor(page, tenants.orgA.admin);
  const body = await (await page.request.get('/api/admin/2fa-coverage?perPage=100')).json();
  const listed = (body.missing.items as { email: string }[]).map((u) => u.email);
  expect(listed).toContain(tenants.orgA.admin.email);
  expect(listed).not.toContain(standIn(1));
  // The seeded lead of the tenant has a login of its own, the two records do not.
  expect((body.roles as { role: string; total: number }[]).find((r) => r.role === 'MENTEE')?.total).toBe(1);
  expect(await (await page.request.get('/api/admin/2fa-coverage?format=csv')).text()).not.toContain('@import.local');
});

test('the invitation file names roles and states, and its times are dates', async ({ page }) => {
  await signInAsTenantActor(page, tenants.orgB.admin);
  const text = await (await page.request.get('/api/admin/invitations?format=csv')).text();
  const [header, first] = text.replace(/^\uFEFF/, '').trim().split('\r\n');
  expect(header).toBe('"Email","Note","Role","Status","Sent (UTC)","Opened (UTC)","Registered (UTC)","Verified (UTC)","Expires (UTC)","Revoked (UTC)","Invited by"');
  expect(first).toMatch(/,"(Mentee|Mentor|Admin)","Sent","\d{4}-\d\d-\d\d \d\d:\d\d",/);
});
