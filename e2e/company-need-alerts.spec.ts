import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, markSuperAdmin } from './helpers/db';
import bcrypt from 'bcryptjs';
import { signInViaApi } from './helpers/auth';
import { seedSkillTaxonomy } from '../src/lib/skillsResolve';
import { defaultOrgId } from '../src/lib/defaultOrg';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// Premium Faz 1 (#530): the daily cron alerts a premium company (holding the
// COMPANY_NEED_MATCH_ALERTS entitlement) when a consenting candidate matches
// one of its open positions — once per candidate (deduped), and never for a
// company without the entitlement. Driven through the admin /api/cron endpoint.
test('need-match alerts fire once for premium companies only, on consenting candidates', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const adminEmail = uniqueEmail('need-admin');
  const premiumUserEmail = uniqueEmail('need-premium-user');
  const freeUserEmail = uniqueEmail('need-free-user');
  const reqUserEmail = uniqueEmail('need-req-user');
  const menteeEmail = uniqueEmail('need-mentee');
  const pw = 'NeedAlertPass123';
  const position = `Backend Developer ${stamp}`;

  // Scope the notification count to THIS candidate via the link (`/p/<id>`,
  // unique per candidate). Counting by (user, type) alone passes only on an
  // empty database: any other consenting mentee whose targetPosition
  // substring-matches the seeded position — the demo data set has one — also
  // alerts this company, and the count silently becomes 2.
  const alertsAbout = (userId: string, menteeId: string) =>
    prisma.notification.count({ where: { userId, type: 'need_match.newCandidate', link: `/p/${menteeId}` } });

  await seedUser(adminEmail, pw, 'ADMIN', 'Need Admin');
  // It drives the /api/cron batch, a platform-wide run: the operator's trigger (#1575).
  await markSuperAdmin(adminEmail);
  const hash = await bcrypt.hash(pw, 10);

  // Requisition.orgId is non-null while Company.orgId is nullable, so the org
  // has to exist first.
  const org = await prisma.organization.upsert({
    where: { slug: 'default' },
    update: {},
    create: { slug: 'default', name: 'Default Organization' },
    select: { id: true },
  });
  // Open positions are Requisitions only since #1875 — the premium and the
  // free company both hold an OPEN one; only the entitlement differs.
  const openRole = { orgId: org.id, title: position, status: 'OPEN', openings: 1, filled: 0, requiredSkills: [] };
  const premiumCo = await prisma.company.create({
    data: {
      name: `Premium Need Co ${stamp}`,
      orgId: org.id,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: { create: openRole },
    },
  });
  const freeCo = await prisma.company.create({
    data: {
      name: `Free Need Co ${stamp}`,
      orgId: org.id,
      requisitions: { create: openRole },
    },
  });
  // #1875: a premium company whose only "position" is a legacy CompanyNeed row
  // (not yet converted) is NOT alerted — the job reads Requisition only, so
  // the number can come from one place. The deploy's backfill converts it.
  const legacyCo = await prisma.company.create({
    data: {
      name: `Legacy Need Co ${stamp}`,
      orgId: org.id,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      needs: { create: { position, count: 1, period: '2026' } },
    },
  });

  // #1387: a second premium company with an open requisition — the dedupe key
  // is per company, so it is alerted independently of the first.
  const reqCo = await prisma.company.create({
    data: {
      name: `Requisition Need Co ${stamp}`,
      orgId: org.id,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: {
        create: { orgId: org.id, title: position, status: 'OPEN', openings: 1, filled: 0, requiredSkills: [] },
      },
    },
  });
  // Negative cases, both premium: an unpublished
  // role must not alert, and neither must a role that is open on paper but
  // already fully staffed.
  const draftCo = await prisma.company.create({
    data: {
      name: `Draft Need Co ${stamp}`,
      orgId: org.id,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: {
        create: { orgId: org.id, title: position, status: 'DRAFT', openings: 1, filled: 0, requiredSkills: [] },
      },
    },
  });
  // Suspended after it opened its role (#1865).
  const suspendedCo = await prisma.company.create({
    data: {
      name: `Suspended Need Co ${stamp}`,
      orgId: org.id,
      verificationStatus: 'SUSPENDED',
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: { create: openRole },
    },
  });
  const filledCo = await prisma.company.create({
    data: {
      name: `Filled Need Co ${stamp}`,
      orgId: org.id,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: {
        create: { orgId: org.id, title: position, status: 'OPEN', openings: 2, filled: 2, requiredSkills: [] },
      },
    },
  });
  const premiumUser = await prisma.user.create({
    data: { email: premiumUserEmail, password: hash, role: 'COMPANY', fullName: 'Premium Co User', skills: [], companyId: premiumCo.id },
  });
  await prisma.user.create({
    data: { email: freeUserEmail, password: hash, role: 'COMPANY', fullName: 'Free Co User', skills: [], companyId: freeCo.id },
  });
  const reqUser = await prisma.user.create({
    data: { email: reqUserEmail, password: hash, role: 'COMPANY', fullName: 'Requisition Co User', skills: [], companyId: reqCo.id },
  });

  // A consenting mentee (publicProfile + TALENT_POOL_VISIBILITY, #527) whose
  // target position matches the need.
  const mentee = await prisma.user.create({
    data: {
      email: menteeEmail, password: hash, role: 'MENTEE', fullName: 'Matching Mentee', skills: [],
      targetPosition: position, publicProfile: true,
      consents: { create: { type: 'TALENT_POOL_VISIBILITY', grantedAt: new Date() } },
    },
  });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    const run1 = await page.request.get('/api/cron');
    expect(run1.ok()).toBeTruthy();

    // Premium company: alert row + in-app notification created exactly once.
    await expect
      .poll(async () => prisma.companyNeedAlert.count({ where: { companyId: premiumCo.id, menteeId: mentee.id } }), { timeout: 10_000 })
      .toBe(1);
    expect(await alertsAbout(premiumUser.id, mentee.id)).toBe(1);

    // Free company: no entitlement → no alert.
    expect(await prisma.companyNeedAlert.count({ where: { companyId: freeCo.id } })).toBe(0);
    // Legacy CompanyNeed only → no alert (#1875).
    expect(await prisma.companyNeedAlert.count({ where: { companyId: legacyCo.id } })).toBe(0);

    // The second premium company is alerted too (#1387).
    await expect
      .poll(async () => prisma.companyNeedAlert.count({ where: { companyId: reqCo.id, menteeId: mentee.id } }), { timeout: 10_000 })
      .toBe(1);
    expect(await alertsAbout(reqUser.id, mentee.id)).toBe(1);

    // …but only for a role that is actually hiring: DRAFT is unpublished, and
    // an OPEN requisition with filled === openings has nobody to hire.
    expect(await prisma.companyNeedAlert.count({ where: { companyId: draftCo.id } })).toBe(0);
    expect(await prisma.companyNeedAlert.count({ where: { companyId: filledCo.id } })).toBe(0);
    expect(await prisma.companyNeedAlert.count({ where: { companyId: suspendedCo.id } })).toBe(0);

    // Running again does not re-alert (deduped).
    const run2 = await page.request.get('/api/cron');
    expect(run2.ok()).toBeTruthy();
    expect(await prisma.companyNeedAlert.count({ where: { companyId: premiumCo.id, menteeId: mentee.id } })).toBe(1);
    expect(await alertsAbout(premiumUser.id, mentee.id)).toBe(1);
    // The dedupe key is [companyId, menteeId]: the second run alerts nobody again.
    expect(await prisma.companyNeedAlert.count({ where: { companyId: reqCo.id, menteeId: mentee.id } })).toBe(1);
  } finally {
    const companyIds = [premiumCo.id, freeCo.id, legacyCo.id, reqCo.id, draftCo.id, filledCo.id, suspendedCo.id];
    await prisma.notification.deleteMany({ where: { userId: { in: [premiumUser.id, reqUser.id] } } });
    await prisma.companyNeedAlert.deleteMany({ where: { menteeId: mentee.id } });
    await prisma.companyNeed.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.requisition.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.companyEntitlement.deleteMany({ where: { companyId: { in: companyIds } } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(premiumUserEmail);
    await cleanupByEmail(freeUserEmail);
    await cleanupByEmail(reqUserEmail);
    await cleanupByEmail(adminEmail);
    for (const id of companyIds) await prisma.company.delete({ where: { id } }).catch(() => {});
  }
});

// #1821: a requisition with required skills is matched on CANONICAL skills
// (RequisitionSkill ↔ UserSkill), not by substring. A candidate holding
// TypeScript is alerted for a TypeScript requisition; a candidate holding only
// Go is NOT alerted for "Django Engineer" — whose title merely contains "go",
// which is exactly what the old two-way substring match fell for.
test('requisition alerts match canonical skills, not letters in the title', async ({ request }) => {
  const stamp = `${Date.now()}`;
  const pw = 'NeedAlertPass123';
  const adminEmail = uniqueEmail('need-skill-admin');
  const coUserEmail = uniqueEmail('need-skill-co');
  const tsEmail = uniqueEmail('need-skill-ts');
  const goEmail = uniqueEmail('need-skill-go');
  const orgId = await defaultOrgId();
  await seedSkillTaxonomy(orgId);
  const skill = (key: string) => prisma.skill.findFirstOrThrow({ where: { orgId, key }, select: { id: true } });
  const [ts, py, go] = await Promise.all([skill('typescript'), skill('python'), skill('go')]);

  await seedUser(adminEmail, pw, 'ADMIN', 'Need Skill Admin');
  // It drives the /api/cron batch, a platform-wide run: the operator's trigger (#1575).
  await markSuperAdmin(adminEmail);
  const hash = await bcrypt.hash(pw, 10);
  const tsCo = await prisma.company.create({
    data: {
      name: `TS Co ${stamp}`,
      orgId,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: {
        create: { orgId, title: `Frontend Role ${stamp}`, status: 'OPEN', openings: 1, filled: 0, requiredSkills: ['TypeScript'], skills: { create: [{ skillId: ts.id }] } },
      },
    },
  });
  const djangoCo = await prisma.company.create({
    data: {
      name: `Django Co ${stamp}`,
      orgId,
      entitlements: { create: { feature: 'COMPANY_NEED_MATCH_ALERTS' } },
      requisitions: {
        create: { orgId, title: 'Django Engineer', status: 'OPEN', openings: 1, filled: 0, requiredSkills: ['Python'], skills: { create: [{ skillId: py.id }] } },
      },
    },
  });
  await prisma.user.create({ data: { email: coUserEmail, password: hash, role: 'COMPANY', fullName: 'TS Co User', skills: [], companyId: tsCo.id } });
  const consent = { create: { type: 'TALENT_POOL_VISIBILITY' as const, grantedAt: new Date() } };
  const tsCand = await prisma.user.create({
    data: { email: tsEmail, password: hash, role: 'MENTEE', fullName: 'TS Candidate', skills: ['TypeScript'], publicProfile: true, orgId, consents: consent, skillRows: { create: [{ skillId: ts.id }] } },
  });
  const goCand = await prisma.user.create({
    data: { email: goEmail, password: hash, role: 'MENTEE', fullName: 'Go Candidate', skills: ['Go'], publicProfile: true, orgId, consents: consent, skillRows: { create: [{ skillId: go.id }] } },
  });

  try {
    expect((await signInViaApi(request, adminEmail, pw)).ok).toBe(true);
    expect((await request.get('/api/cron')).ok()).toBeTruthy();

    await expect
      .poll(async () => prisma.companyNeedAlert.count({ where: { companyId: tsCo.id, menteeId: tsCand.id } }), { timeout: 10_000 })
      .toBe(1);
    expect(await prisma.companyNeedAlert.count({ where: { companyId: djangoCo.id, menteeId: goCand.id } })).toBe(0);
    expect(await prisma.companyNeedAlert.count({ where: { companyId: tsCo.id, menteeId: goCand.id } })).toBe(0);
  } finally {
    const companyIds = [tsCo.id, djangoCo.id];
    await prisma.companyNeedAlert.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.requisition.deleteMany({ where: { companyId: { in: companyIds } } });
    await prisma.companyEntitlement.deleteMany({ where: { companyId: { in: companyIds } } });
    for (const email of [tsEmail, goEmail, coUserEmail, adminEmail]) await cleanupByEmail(email);
    for (const id of companyIds) await prisma.company.delete({ where: { id } }).catch(() => {});
  }
});
