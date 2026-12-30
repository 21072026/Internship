import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// EPIC B2 — reusable per-user consent. Off by default; grant/revoke persists.
test('user can grant and revoke a consent', async ({ page }) => {
  const email = uniqueEmail('consent-mentee');
  await seedUser(email, 'MenteePass123', 'MENTEE', 'Consent Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'MenteePass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    // Off by default.
    let got = await (await page.request.get('/api/consent')).json();
    expect(got.consents.AI_CV_PARSING ?? false).toBe(false);

    // Grant.
    const grant = await page.request.post('/api/consent', { data: { type: 'AI_CV_PARSING', granted: true } });
    expect(grant.ok()).toBeTruthy();
    got = await (await page.request.get('/api/consent')).json();
    expect(got.consents.AI_CV_PARSING).toBe(true);

    // Revoke.
    await page.request.post('/api/consent', { data: { type: 'AI_CV_PARSING', granted: false } });
    got = await (await page.request.get('/api/consent')).json();
    expect(got.consents.AI_CV_PARSING).toBe(false);
  } finally {
    await cleanupByEmail(email);
  }
});

// #4575 — withdrawing means "stop and forget": what the consent produced goes in
// the same request, and nobody else's rows do.
test('withdrawing a consent deletes what was collected and generated under it', async ({ page }) => {
  const email = uniqueEmail('consent-withdraw');
  const otherEmail = uniqueEmail('consent-other');
  const me = await seedUser(email, 'MenteePass123', 'MENTEE', 'Withdrawing Mentee');
  const other = await seedUser(otherEmail, 'MenteePass123', 'MENTEE', 'Other Mentee');
  const orgId = (await prisma.organization.findUniqueOrThrow({ where: { slug: 'default' } })).id;
  const artifact = (taskId: string, subjectUserId: string | null) =>
    prisma.aiArtifact.create({ data: { orgId, taskId, subjectUserId, createdById: other.id, inputHash: `h-${me.id}`, content: 'x' } });
  const tasks = async (subjectUserId: string | null) =>
    (await prisma.aiArtifact.findMany({ where: { subjectUserId, inputHash: `h-${me.id}` }, select: { taskId: true } })).map((a) => a.taskId).sort();
  try {
    for (const id of [me.id, other.id]) {
      await prisma.pageView.create({ data: { userId: id, path: '/portal' } });
      for (const task of ['cv_feedback', 'interaction_summary', 'interview_prep']) await artifact(task, id);
      await prisma.profileDigest.create({ data: { userId: id, digest: 'x', themes: [], sourceHash: 'h' } });
    }
    await artifact('thread_summary', null);
    await signInAndSettle(page, email, 'MenteePass123', '/portal');
    const withdraw = async (type: string) => {
      const res = await page.request.post('/api/consent', { data: { type, granted: false } });
      expect(res.status(), await res.text()).toBe(200);
    };

    await withdraw('ACTIVITY_TRACKING');
    expect(await prisma.pageView.count({ where: { userId: me.id } })).toBe(0);
    expect(await tasks(me.id)).toEqual(['cv_feedback', 'interaction_summary', 'interview_prep']);

    await withdraw('AI_INTERACTION_SUMMARY');
    expect(await tasks(me.id)).toEqual(['cv_feedback', 'interview_prep']);
    expect(await tasks(null)).toEqual([]);
    expect(await prisma.profileDigest.count({ where: { userId: me.id } })).toBe(1);

    // Interview preparation asks for no consent, so no withdrawal takes it.
    await withdraw('AI_CV_PARSING');
    expect(await tasks(me.id)).toEqual(['interview_prep']);
    expect(await prisma.profileDigest.count({ where: { userId: me.id } })).toBe(0);

    expect(await prisma.pageView.count({ where: { userId: other.id } })).toBe(1);
    expect(await tasks(other.id)).toEqual(['cv_feedback', 'interaction_summary', 'interview_prep']);
    expect(await prisma.profileDigest.count({ where: { userId: other.id } })).toBe(1);
  } finally {
    await prisma.aiArtifact.deleteMany({ where: { inputHash: `h-${me.id}` } });
    await cleanupByEmail(email);
    await cleanupByEmail(otherEmail);
  }
});
