import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// Whoever is given a project, a role or a cohort to look after is told so.
test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('a new project owner, role owner and programme admin each hear about it once', async ({ page }) => {
  const stamp = Date.now();
  const emails = ['hn-admin', 'hn-mentor', 'hn-company', 'hn-prog'].map((p) => uniqueEmail(p));
  const org = await prisma.organization.create({ data: { name: `HN ${stamp}`, slug: `hn-${stamp}` } });
  const orgId = org.id;
  try {
    const admin = await seedUser(emails[0], PW, 'ADMIN', 'Notice Admin', orgId);
    const mentor = await seedUser(emails[1], PW, 'MENTOR', 'Notice Mentor', orgId);
    const contact = await seedUser(emails[2], PW, 'COMPANY', 'Notice Contact', orgId);
    const coordinator = await seedUser(emails[3], PW, 'ADMIN', 'Notice Coordinator', orgId);
    const company = await prisma.company.create({ data: { orgId, name: 'Notice Co' } });
    await prisma.user.update({ where: { id: contact.id }, data: { companyId: company.id } });
    await prisma.user.update({ where: { id: coordinator.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
    const cohort = await prisma.cohort.create({ data: { orgId, name: 'Spring' } });
    const project = await prisma.project.create({ data: { orgId, name: 'Handed project', ownerType: 'ADMIN', ownerUserId: admin.id } });
    const role = await prisma.requisition.create({ data: { orgId, companyId: company.id, title: 'Handed role', status: 'DRAFT', openings: 1 } });
    await signInAsFreshUser(page, emails[0], PW, '/admin');

    const keysOf = async (userId: string) => (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map((n) => [n.type, n.link]);
    const api = page.request;
    for (let twice = 0; twice < 2; twice++) {
      expect((await api.put(`/api/projects/${project.id}`, { data: { ownerType: 'MENTOR', ownerUserId: mentor.id } })).status()).toBe(200);
      expect((await api.patch(`/api/requisitions/${role.id}`, { data: { ownerId: contact.id } })).status()).toBe(200);
    }
    expect((await api.post('/api/admin/roles', { data: { userId: coordinator.id, cohortId: cohort.id } })).status()).toBe(201);

    expect(await keysOf(mentor.id)).toEqual([['project.ownerAssigned', expect.stringContaining(project.id)]]);
    expect(await keysOf(contact.id)).toEqual([['requisition.ownerAssigned', `/company/requisitions/${role.id}`]]);
    expect(await keysOf(coordinator.id)).toEqual([['admin_scope.granted', '/admin']]);

    // Taking something yourself is no news.
    expect((await api.put(`/api/projects/${project.id}`, { data: { ownerType: 'ADMIN' } })).status()).toBe(200);
    expect(await keysOf(admin.id)).toEqual([]);
  } finally {
    await prisma.conversation.deleteMany({ where: { project: { orgId } } });
    await prisma.project.deleteMany({ where: { orgId } });
    await prisma.requisition.deleteMany({ where: { orgId } });
    await prisma.cohort.deleteMany({ where: { orgId } });
    for (const email of emails) await cleanupByEmail(email);
    await prisma.company.deleteMany({ where: { orgId } });
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  }
});
