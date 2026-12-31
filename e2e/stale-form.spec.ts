import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// A form that was open while somebody else saved sends only what its own user
// changed. It used to send every field back, the values it had loaded included.

const PW = 'StaleForm123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('saving an open form leaves what changed meanwhile alone', async ({ page }) => {
  const stamp = Date.now();
  const adminEmail = uniqueEmail('sf-admin');
  const otherEmail = uniqueEmail('sf-other');
  const org = await prisma.organization.create({ data: { name: 'Stale Form Org', slug: `stale-form-${stamp}` } });
  await seedUser(adminEmail, PW, 'ADMIN', 'SF Admin', org.id);
  const other = await seedUser(otherEmail, PW, 'ADMIN', 'SF Other', org.id);
  const company = await prisma.company.create({ data: { orgId: org.id, name: `SF Company ${stamp}`, industry: 'Retail', address: 'Old Street 1' } });
  const requisition = await prisma.requisition.create({
    data: { orgId: org.id, companyId: company.id, title: `SF Role ${stamp}`, status: 'OPEN', openings: 2, filled: 0, requiredSkills: ['SQL'] },
  });
  const project = await prisma.project.create({
    data: { orgId: org.id, name: `SF Project ${stamp}`, goals: 'Old goals', ownerType: 'ADMIN', ownerUserId: other.id, members: { create: { userId: other.id, role: 'OWNER' } } },
  });

  try {
    await signInAndSettle(page, adminEmail, PW, '/admin');

    // An accepted offer fills a place while the title is being corrected.
    await page.goto('/admin/requisitions');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Filled')).toHaveValue('0');
    await prisma.requisition.update({ where: { id: requisition.id }, data: { filled: 1, city: 'Bonn' } });
    await form.getByLabel('Title').fill(`SF Role ${stamp} corrected`);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toHaveCount(0);
    expect(await prisma.requisition.findUniqueOrThrow({ where: { id: requisition.id } })).toMatchObject({
      title: `SF Role ${stamp} corrected`, filled: 1, city: 'Bonn', status: 'OPEN', requiredSkills: ['SQL'],
    });

    // A company: the address changes elsewhere, the industry here.
    await page.goto('/admin/companies');
    await page.getByRole('button', { name: `Edit company: SF Company ${stamp}` }).first().click();
    const companyForm = page.getByRole('dialog');
    await expect(companyForm.getByLabel('Industry')).toHaveValue('Retail');
    await prisma.company.update({ where: { id: company.id }, data: { address: 'New Street 2' } });
    await companyForm.getByLabel('Industry').fill('Logistics');
    await companyForm.locator('button[type="submit"]').click();
    await expect(companyForm).toHaveCount(0);
    expect(await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).toMatchObject({ industry: 'Logistics', address: 'New Street 2' });

    // Another admin's project stays theirs when a colleague corrects the description.
    await page.goto('/admin/projects');
    await page.getByRole('button', { name: 'Edit project' }).click();
    const projectForm = page.getByTestId('project-form');
    await expect(projectForm).toBeVisible();
    await prisma.project.update({ where: { id: project.id }, data: { goals: 'New goals' } });
    await projectForm.locator('#project-form-description').fill('Corrected description');
    await projectForm.locator('button[type="submit"]').click();
    await expect(projectForm).toHaveCount(0);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).toMatchObject({
      description: 'Corrected description', goals: 'New goals', ownerUserId: other.id,
    });
  } finally {
    await prisma.project.deleteMany({ where: { id: project.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    for (const email of [adminEmail, otherEmail]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
