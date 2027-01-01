import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// An admin often knows the person at a company, not the company: the search
// finds the account by its people and says who matched. Projects are found by
// name, and a cohort in the archive opens there.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the search finds an account by its people, a project, and a cohort in the archive', async ({ page }) => {
  const stamp = Date.now().toString(36).replace(/i/g, 'j');
  const org = await prisma.organization.create({ data: { name: `Find ${stamp}`, slug: `find-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('find-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Find Admin', org.id);
  const acme = await prisma.company.create({
    data: { orgId: org.id, name: 'Acme Works', contactName: 'Petra Kranz', contactPhone: '+49 30 5550101', contacts: { create: { orgId: org.id, name: 'Jonas Weber', phone: '+49 30 5550102' } } },
  });
  const project = await prisma.project.create({ data: { orgId: org.id, name: 'Kranz portal', ownerType: 'ADMIN', ownerUserId: admin.id } });
  const cohort = await prisma.cohort.create({ data: { orgId: org.id, name: 'Kranz intake', archivedAt: new Date() } });
  const find = async (q: string) => (await page.request.get(`/api/search?q=${encodeURIComponent(q)}`)).json();
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    const hit = (contact: string | null) => [{ id: acme.id, name: 'Acme Works', contact, href: `/admin/companies/${acme.id}` }];
    expect((await find('jonas weber')).companies).toEqual(hit('Jonas Weber'));
    expect((await find('5550101')).companies).toEqual(hit('Petra Kranz'));
    expect((await find('acme')).companies).toEqual(hit(null));

    await page.getByTestId('global-search-input').first().fill('kranz');
    await expect(page.getByTestId(`global-search-option-company-${acme.id}`).first()).toContainText('Petra Kranz');
    await expect(page.getByTestId(`global-search-option-project-${project.id}`).first()).toBeVisible();
    await page.getByTestId(`global-search-option-cohort-${cohort.id}`).first().click();
    await expect(page.locator('#main-content').getByText('Kranz intake')).toBeVisible();
  } finally {
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.project.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.user.delete({ where: { id: admin.id } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
