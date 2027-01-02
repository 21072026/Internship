import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';

// The figures of /admin/analytics against rows we know (#4274), in an org of
// our own so every number is exact.
const PW = 'AnalyticsNum123!';
const day = (iso: string) => new Date(`${iso}T09:00:00Z`);

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('all time is all time, a handed-over record counts once, loss reasons follow the range', async ({ playwright, baseURL }) => {
  const stamp = Date.now().toString(36);
  const org = await prisma.organization.create({ data: { name: `Numbers ${stamp}`, slug: `numbers-${stamp}` } });
  const emails = ['admin', 'm1', 'm2', 'a', 'b', 'c'].map((l) => uniqueEmail(`num-${l}`));
  const [admin, m1, m2, a, b, c] = [
    await seedUser(emails[0], PW, 'ADMIN', 'Num Admin', org.id),
    await seedUser(emails[1], PW, 'MENTOR', 'Num One', org.id),
    await seedUser(emails[2], PW, 'MENTOR', 'Num Two', org.id),
    await seedUser(emails[3], PW, 'MENTEE', 'Num Handed', org.id),
    await seedUser(emails[4], PW, 'MENTEE', 'Num Lost', org.id),
    await seedUser(emails[5], PW, 'MENTEE', 'Num WonBack', org.id),
  ];
  const cohort = await prisma.cohort.create({ data: { orgId: org.id, name: `Numbers ${stamp}` } });
  const ctx = await playwright.request.newContext({ baseURL });
  try {
    const rel = (data: object) => prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: m1.id, ...data } as never });
    // Handed over while hired: one record, two links.
    const first = await rel({ menteeId: a.id, startDate: day('2023-02-10'), status: 'COMPLETED', completedAt: new Date(), cohortId: cohort.id, lifecycleState: 'ENDED_REASSIGNED', pipelineStatus: 'HIRED_660' });
    await rel({ menteeId: a.id, mentorId: m2.id, cohortId: cohort.id, startDate: new Date(), previousRelationId: first.id, pipelineStatus: 'HIRED_660' });
    // Won back after leaving: two records.
    const left = await rel({ menteeId: c.id, startDate: day('2023-03-10'), status: 'COMPLETED', lifecycleState: 'ENDED_CHURNED', pipelineStatus: 'INTERNSHIP_DROPPED_460' });
    await rel({ menteeId: c.id, startDate: new Date(), previousRelationId: left.id });
    // Dropped in 2023, with a contact and an unanswered attempt before it.
    const lost = await rel({ menteeId: b.id, startDate: day('2023-01-10'), pipelineStatus: 'INTERNSHIP_DROPPED_460' });
    await prisma.statusChange.create({ data: { relationId: lost.id, fromStatus: 'APPLICATION_100', toStatus: 'INTERNSHIP_DROPPED_460', reasonCode: 'NO_RESPONSE', changedById: admin.id, createdAt: day('2023-01-20') } });
    await prisma.interactionLog.createMany({
      data: [
        { relationId: lost.id, type: 'Call', notes: 'spoke', date: day('2023-01-12') },
        { relationId: lost.id, type: 'Call', notes: 'no answer', outcome: 'NOT_REACHED', date: day('2023-01-13') },
      ],
    });

    expect((await signInViaApi(ctx, emails[0], PW, { headers: freshIp('analytics-numbers') })).error).toBeNull();
    const get = async (path: string) => (await ctx.get(`/api/admin/analytics${path}`)).json();
    const now = new Date();
    const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    const all = await get('?from=all');
    expect(all.range.from).toBe('2023-01-10');
    expect(all.engagement.interactions).toBe(1); // the unanswered attempt is not a contact
    // The newest 24 months, so the current one is there.
    expect(all.trends.months).toHaveLength(24);
    expect(all.trends.months.at(-1)).toBe(thisMonth);
    // Started this month: the won-back record, not the hand-over.
    expect(all.trends.newRelations.at(-1)).toBe(1);
    // handed over (1) + won back (2) + dropped (1)
    expect(all.totalRelations).toBe(4);
    expect(all.funnel.HIRED_660).toBe(1);
    expect(all.conversionToHired).toBe(25);

    // The same person, once, in the cohort list; and a change of mentor is not
    // a finished programme (#4405).
    const cohorts = (await (await ctx.get('/api/cohorts')).json()).cohorts;
    expect(cohorts).toMatchObject([{ id: cohort.id, interns: 1, distribution: { HIRED_660: 1 } }]);
    expect((await get('/outcomes')).overall.eligible).toBe(0);

    // The chart's bars add up to the headline of the same window.
    const january = await get('?from=2023-01-01&to=2023-01-31');
    expect(january.trends.interactions).toEqual([1]);
    expect(january.engagement.interactions).toBe(1);

    // No bounds stays the documented six months.
    expect((await get('')).trends.months).toHaveLength(6);

    const reasons = async (qs: string) =>
      (await get(`/aging${qs}`)).dropReasons.map(({ people, ...row }: { people: unknown[] }) => ({ ...row, named: people.length }));
    const hit = [{ pipelineStatus: 'INTERNSHIP_DROPPED_460', reasonCode: 'NO_RESPONSE', count: 1, named: 1 }];
    expect(await reasons('?from=2023-01-01&to=2023-01-31')).toEqual(hit);
    expect(await reasons('?from=2024-01-01&to=2024-12-31')).toEqual([]);
    expect(await reasons('?from=all')).toEqual(hit);

    // A bar opens the candidate list on that stage: the stage a record is at
    // now, not the one it was handed over on.
    await prisma.mentorshipRelation.updateMany({ where: { orgId: org.id, mentorId: m2.id }, data: { pipelineStatus: 'EMPLOYED_700' } });
    const names = async (stage: string) => ((await (await ctx.get(`/api/candidates?status=${stage}`)).json()).candidates as { fullName: string }[]).map((x) => x.fullName);
    expect(await names('HIRED_660')).toEqual([]);
    expect(await names('EMPLOYED_700')).toEqual(['Num Handed']);
  } finally {
    await ctx.dispose();
    const relation = { orgId: org.id };
    await prisma.interactionLog.deleteMany({ where: { relation } });
    await prisma.statusChange.deleteMany({ where: { relation } });
    await prisma.mentorshipRelation.deleteMany({ where: relation });
    await prisma.cohort.deleteMany({ where: relation });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
