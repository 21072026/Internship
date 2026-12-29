import { test, expect } from '@playwright/test';
import crypto from 'crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';

// The contributor-terms report lists people, so it stays inside the caller's
// organisation — on the page and in the file (#3588: the tenant middleware is
// off in every deployment, so the query carries the tenant itself).

const PASSWORD = 'CtrScope123!';

test.afterAll(async () => prisma.$disconnect());

test('the contributor-terms report lists only the caller\'s own organisation', { tag: '@smoke' }, async ({ playwright }) => {
  const terms = await prisma.contributorTerms.findFirst({ where: { key: 'default' } });
  test.skip(!terms, 'no contributor terms seeded in this database');
  const s = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const [orgA, orgB] = await Promise.all(
    ['a', 'b'].map((k) => prisma.organization.create({ data: { name: `CT ${k} ${s}`, slug: `ct-${k}-${s}`, plan: 'ENTERPRISE' } }))
  );
  const [adminMail, ownMail, foreignMail] = ['ct-admin', 'ct-own', 'ct-foreign'].map((p) => uniqueEmail(p).toLowerCase());
  const ctx = await playwright.request.newContext();
  try {
    const admin = await seedUser(adminMail, PASSWORD, 'ADMIN', 'CT Admin', orgA.id);
    await prisma.user.update({ where: { id: admin.id }, data: { adminLevel: 'ORG_ADMIN' } });
    const own = await seedUser(ownMail, PASSWORD, 'MENTEE', 'CT Own', orgA.id);
    const foreign = await seedUser(foreignMail, PASSWORD, 'MENTEE', 'CT Foreign', orgB.id);
    // A foreign project the caller's own person sits on is not the caller's either.
    const project = await prisma.project.create({
      data: { name: `CT Foreign Project ${s}`, ownerType: 'ADMIN', ownerUserId: foreign.id, orgId: orgB.id, members: { create: [{ userId: foreign.id, role: 'MENTEE' }, { userId: own.id, role: 'MENTEE' }] } },
    });
    const signed = await signInViaApi(ctx, adminMail, PASSWORD);
    expect(signed.ok, `sign-in failed: ${signed.error}`).toBe(true);

    for (const path of ['/admin/contributor-terms', '/api/admin/export/contributor-terms']) {
      const res = await ctx.get(path);
      expect(res.status(), path).toBe(200);
      const body = await res.text();
      expect(body, path).toContain(own.id);
      expect(body, path).not.toContain(foreign.id);
      expect(body, path).not.toContain(foreignMail);
      expect(body, path).not.toContain(project.id);
    }
  } finally {
    await ctx.dispose();
    await prisma.project.deleteMany({ where: { orgId: { in: [orgA.id, orgB.id] } } });
    for (const e of [ownMail, foreignMail, adminMail]) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
  }
});
