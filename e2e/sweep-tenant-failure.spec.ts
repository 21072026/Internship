import { test, expect } from '@playwright/test';
import { prisma as appPrisma } from '@/lib/prisma';
import { sendEvaluationReminders } from '@/lib/evaluationDue';
import { sweepDueRosterFeeds } from '@/lib/rosterFeedRunner';
import { sendWeeklyMissingDocumentReminders } from '@/services/emailService';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

// A scheduled sweep walks every tenant in one job. One tenant whose data makes
// its step throw must not cost the tenants after it theirs (#1572).
//
// The sweeps run in THIS process, so a failing tenant is made by letting the
// app's own Prisma client refuse the queries that name it. Local only: against
// a deployed target the sweeps would run for its real tenants.
const local = !process.env.BASE_URL;
const PW = 'SweepFailure123!';
const DAY = 86_400_000;

type Delegate = Record<string, (args?: unknown) => unknown>;

/** Make `delegate[method]` reject whenever its arguments mention `needle`. */
function failWhenNamed(delegate: unknown, method: string, needle: string): () => void {
  const target = delegate as Delegate;
  const original = target[method];
  target[method] = (args?: unknown) =>
    JSON.stringify(args ?? null).includes(needle) ? Promise.reject(new Error('synthetic tenant failure')) : original.call(target, args);
  return () => { target[method] = original; };
}

test.describe('a failing tenant does not stop a sweep', () => {
  test.skip(!local, 'runs the sweeps in-process against the local database');
  test.describe.configure({ mode: 'default' });

  const stamp = Date.now().toString(36);
  // Ids that sort first / last, so the broken tenant is always visited before the healthy one.
  const broken = `0000broken${stamp}`;
  const healthy = `zzzzhealthy${stamp}`;
  const emails: string[] = [];
  const people: Record<string, { mentor: string; mentee: string; relation: string }> = {};
  const undo: (() => void)[] = [];

  test.beforeAll(async () => {
    for (const id of [broken, healthy]) {
      await prisma.organization.create({ data: { id, name: `Sweep ${id}`, slug: id } });
      await prisma.pipelineStage.create({ data: { orgId: id, key: 'ON_THE_JOB', label: 'On the job', order: 0 } });
      await prisma.setting.createMany({
        data: [
          { orgId: id, key: 'evaluationInterimStage', value: 'ON_THE_JOB' },
          { orgId: id, key: 'evaluationInterimDays', value: '1' },
        ],
      });
      const [mentorEmail, menteeEmail] = [uniqueEmail(`sweep-mentor-${id}`), uniqueEmail(`sweep-mentee-${id}`)];
      emails.push(mentorEmail, menteeEmail);
      const mentor = (await seedUser(mentorEmail, PW, 'MENTOR', 'Sweep Mentor', id)).id;
      const mentee = (await seedUser(menteeEmail, PW, 'MENTEE', 'Sweep Mentee', id)).id;
      const relation = (
        await prisma.mentorshipRelation.create({
          data: { orgId: id, mentorId: mentor, menteeId: mentee, pipelineStatus: 'ON_THE_JOB', startDate: new Date(Date.now() - 2 * DAY) },
        })
      ).id;
      people[id] = { mentor, mentee, relation };
    }
  });

  test.afterEach(() => { while (undo.length) undo.pop()!(); });

  test.afterAll(async () => {
    const orgId = { in: [broken, healthy] };
    await prisma.rosterFeed.deleteMany({ where: { orgId } });
    await prisma.documentRequirement.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    for (const email of emails) await cleanupByEmail(email);
    await prisma.setting.deleteMany({ where: { orgId } });
    await prisma.pipelineStage.deleteMany({ where: { orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  test('evaluation due rows: the next tenant still gets its own', async () => {
    undo.push(failWhenNamed(appPrisma.mentorshipRelation, 'findMany', broken));
    // The run still ends red, so the queue retries it and nobody reads it as clean.
    await expect(sendEvaluationReminders(new Date(), { orgIds: [broken, healthy] })).rejects.toThrow('1 step(s) failed');
    expect(await prisma.evaluationDue.count({ where: { orgId: healthy } })).toBe(1);
  });

  test('evaluation reminders: one row that fails does not hold back the rest', async () => {
    await prisma.evaluationDue.deleteMany({ where: { orgId: { in: [broken, healthy] } } });
    for (const [id, daysAgo] of [[broken, 2], [healthy, 1]] as const) {
      await prisma.evaluationDue.create({ data: { orgId: id, relationId: people[id].relation, type: 'INTERIM', dueAt: new Date(Date.now() - daysAgo * DAY) } });
    }
    undo.push(failWhenNamed(appPrisma.evaluation, 'count', people[broken].relation));
    await expect(sendEvaluationReminders(new Date(), { orgIds: [broken, healthy] })).rejects.toThrow('1 step(s) failed');
    expect((await prisma.evaluationDue.findFirstOrThrow({ where: { orgId: healthy } })).remindersSent).toBe(1);
  });

  test('a retry after the failure clears serves the tenant that was missed, and only that one', async () => {
    await expect(sendEvaluationReminders(new Date(), { orgIds: [broken, healthy] })).resolves.toMatchObject({ reminded: 1 });
    expect((await prisma.evaluationDue.findFirstOrThrow({ where: { orgId: healthy } })).remindersSent).toBe(1);
  });

  test('missing documents: the next tenant is still reminded', async () => {
    for (const id of [broken, healthy]) {
      await prisma.documentRequirement.create({ data: { orgId: id, key: 'id-card', labels: { en: 'Identity card' }, appliesToRole: 'MENTEE' } });
    }
    undo.push(failWhenNamed(appPrisma.user, 'findMany', broken));
    await expect(sendWeeklyMissingDocumentReminders()).rejects.toThrow('1 step(s) failed');
    expect(await prisma.documentRequirementReminder.count({ where: { menteeId: people[healthy].mentee } })).toBe(2);
  });

  test('roster feeds: bookkeeping that fails on one feed does not stop the next', async () => {
    for (const id of [broken, healthy]) {
      await prisma.rosterFeed.create({
        data: { id: `${id}feed`, orgId: id, name: 'Sweep feed', enabled: true, cronExpression: '* * * * *', columnMap: {}, createdAt: new Date(Date.now() - DAY) },
      });
    }
    // The claim itself is let through; the run's own bookkeeping is what breaks.
    undo.push(failWhenNamed(appPrisma.rosterFeed, 'updateMany', `"${broken}feed"},"data":{"lastRunAt"`));
    const ran = await sweepDueRosterFeeds();
    expect(ran.find((r) => r.feedId === `${broken}feed`)?.status).toBe('error');
    expect(ran.find((r) => r.feedId === `${healthy}feed`)).toBeDefined();
    expect((await prisma.rosterFeed.findUniqueOrThrow({ where: { id: `${healthy}feed` } })).lastRunAt).not.toBeNull();
    expect((await prisma.rosterFeed.findUniqueOrThrow({ where: { id: `${broken}feed` } })).claimedUntil).toBeNull();
  });
});
