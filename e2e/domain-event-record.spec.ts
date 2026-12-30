import crypto from 'crypto';
import { test, expect } from '@playwright/test';
import { prisma } from './helpers/db';
import { prisma as appPrisma } from '../src/lib/prisma';
import { runWithOrg } from '../src/lib/orgContext';
import { listRetentionEntries } from '../src/lib/retentionPrune';
import { pruneDomainEvents } from '../src/lib/retentionEntries';
import { emit, emitInTransaction, runOutboxRelay } from '../src/lib/events/emit';
import { moveStage } from '../src/lib/stageMove';
import { deliveryKey } from '../src/lib/events/subscribers';

/**
 * The DomainEvent record (#1691): tenant data, and pruned by the one registry.
 *
 * The scoping probe follows e2e/tenant-models-registered.spec.ts: a read with
 * NO tenant filter of its own, through the app client inside `runWithOrg()`,
 * returns one tenant's row only if the middleware knows the model — asked in
 * both directions, with the flag-off control showing both rows exist.
 *
 * The prune half asserts the sweep crosses tenants (it runs with no session)
 * and stops at the cutoff. SYNTHETIC ONLY: two throwaway orgs per run.
 */

type Seeded = { orgId: string; fresh: string; old: string };

const DAY = 24 * 60 * 60 * 1000;

async function seed(label: string, stamp: string): Promise<Seeded> {
  const org = await prisma.organization.create({ data: { name: `DE ${label} ${stamp}`, slug: `de-${label}-${stamp}` } });
  const base = {
    orgId: org.id,
    name: 'pipeline.stage_change',
    version: 1,
    payload: { relationId: `rel-${label}`, from: 'APPLICATION_100', to: 'APPROVAL_PENDING_220' },
    actorType: 'system',
    subjectType: 'MentorshipRelation',
    subjectId: `rel-${label}`,
  };
  const fresh = await prisma.domainEvent.create({ data: base });
  const old = await prisma.domainEvent.create({ data: { ...base, createdAt: new Date(Date.now() - 400 * DAY) } });
  return { orgId: org.id, fresh: fresh.id, old: old.id };
}

let a: Seeded | undefined;
let b: Seeded | undefined;
let flagBefore: string | undefined;

test.beforeAll(async () => {
  flagBefore = process.env.MT_ENFORCE_ISOLATION;
  delete process.env.MT_ENFORCE_ISOLATION;
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  a = await seed('a', stamp);
  b = await seed('b', stamp);
});

test.afterAll(async () => {
  delete process.env.MT_ENFORCE_ISOLATION;
  const ids = [a?.orgId, b?.orgId].filter((x): x is string => !!x);
  await prisma.domainEvent.deleteMany({ where: { orgId: { in: ids } } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
  if (flagBefore !== undefined) process.env.MT_ENFORCE_ISOLATION = flagBefore;
  await prisma.$disconnect();
  await appPrisma.$disconnect();
});

const read = (ids: string[]) =>
  appPrisma.domainEvent.findMany({ where: { id: { in: ids } }, select: { id: true }, orderBy: { id: 'asc' } });

test('a DomainEvent read with no tenant filter sees only the bound org, both ways', { tag: '@smoke' }, async () => {
  const ids = [a!.fresh, b!.fresh];
  // Control: with the flag off both rows are there to be filtered.
  expect((await runWithOrg(a!.orgId, () => read(ids))).length).toBe(2);

  process.env.MT_ENFORCE_ISOLATION = 'true';
  try {
    expect((await runWithOrg(a!.orgId, () => read(ids))).map((r) => r.id), 'DomainEvent missing from TENANT_MODELS').toEqual([
      a!.fresh,
    ]);
    expect((await runWithOrg(b!.orgId, () => read(ids))).map((r) => r.id)).toEqual([b!.fresh]);
  } finally {
    delete process.env.MT_ENFORCE_ISOLATION;
  }
});

test('the domainEvent retention entry is registered and prunes every tenant up to the cutoff', async () => {
  const entry = listRetentionEntries().find((e) => e.key === 'domainEvent');
  expect(entry?.settingKey).toBe('domainEventRetentionDays');
  expect(entry?.defaultDays).toBe(90);

  const all = [a!.fresh, a!.old, b!.fresh, b!.old];
  // Large budget, small batches: both tenants' old rows go (other suites' rows
  // older than a year may go too — that is the entry doing its job).
  const outcome = await pruneDomainEvents(new Date(Date.now() - 90 * DAY), { batchSize: 1, budget: 10_000 });
  expect(outcome.deleted).toBeGreaterThanOrEqual(2);
  const left = await prisma.domainEvent.findMany({ where: { id: { in: all } }, select: { id: true } });
  expect(left.map((r) => r.id).sort()).toEqual([a!.fresh, b!.fresh].sort());
});

test('a row still owed a delivery is never pruned', async () => {
  const owed = await prisma.domainEvent.create({
    data: { orgId: a!.orgId, name: 'pipeline.stage_change', payload: {}, status: 'PENDING', createdAt: new Date(Date.now() - 400 * DAY) },
  });
  await pruneDomainEvents(new Date(Date.now() - 90 * DAY), { batchSize: 50, budget: 10_000 });
  expect(await prisma.domainEvent.findUnique({ where: { id: owed.id } })).not.toBeNull();
  await prisma.domainEvent.delete({ where: { id: owed.id } });
});

/* The outbox (#1680). */

const jobsOf = (eventId: string) => prisma.job.findMany({ where: { idempotencyKey: { startsWith: `${eventId}:` } }, select: { idempotencyKey: true, orgId: true } });

test('emitInTransaction: a rollback leaves neither the event nor its jobs; a commit leaves both', async () => {
  const relationId = `rel-tx-${crypto.randomBytes(4).toString('hex')}`;
  const payload = { relationId, from: 'APPLICATION_100', to: 'APPROVAL_PENDING_220' };
  let ghost: string | null = null;
  await expect(
    appPrisma.$transaction(async (tx) => {
      ghost = await emitInTransaction(tx, 'pipeline.stage_change', payload, { orgId: a!.orgId });
      throw new Error('rolled back');
    }),
  ).rejects.toThrow('rolled back');
  expect(ghost).not.toBeNull();
  expect(await prisma.domainEvent.count({ where: { subjectId: relationId } })).toBe(0);
  expect(await jobsOf(ghost!)).toHaveLength(0);

  const id = await appPrisma.$transaction((tx) => emitInTransaction(tx, 'pipeline.stage_change', payload, { orgId: a!.orgId }));
  expect((await prisma.domainEvent.findUniqueOrThrow({ where: { id: id! } })).status).toBe('RELAYED');
  expect((await jobsOf(id!)).length).toBeGreaterThan(0);
  await prisma.job.deleteMany({ where: { idempotencyKey: { startsWith: `${id}:` } } });
});

test('the relay finishes every tenant\'s owed events once, with isolation enforced', async () => {
  const id = (await emit('pipeline.stage_change', { relationId: `rel-relay-${a!.orgId}`, from: 'APPLICATION_100', to: 'APPROVAL_PENDING_220' }, { orgId: a!.orgId }))!;
  const expected = (await jobsOf(id)).map((j) => j.idempotencyKey).sort();
  expect(expected).toContain(deliveryKey(id, 'webhook'));
  const other = (await emit('pipeline.stage_change', { relationId: `rel-relay-${b!.orgId}`, from: 'APPLICATION_100', to: 'APPROVAL_PENDING_220' }, { orgId: b!.orgId }))!;

  // The process died between the row and its jobs, two minutes ago.
  const died = { status: 'PENDING' as const, relayedAt: null, createdAt: new Date(Date.now() - 2 * 60_000) };
  for (const e of [id, other]) {
    await prisma.job.deleteMany({ where: { idempotencyKey: { startsWith: `${e}:` } } });
    await prisma.domainEvent.update({ where: { id: e }, data: died });
  }

  process.env.MT_ENFORCE_ISOLATION = 'true';
  try {
    await runOutboxRelay();
    // A second pass over an already queued event finds the jobs by key.
    await prisma.domainEvent.update({ where: { id }, data: died });
    await runOutboxRelay();
  } finally {
    delete process.env.MT_ENFORCE_ISOLATION;
  }

  const jobs = await jobsOf(id);
  expect(jobs.map((j) => j.idempotencyKey).sort()).toEqual(expected);
  expect(jobs.every((j) => j.orgId === a!.orgId)).toBe(true);
  expect((await jobsOf(other)).length).toBe(expected.length);
  const rows = await prisma.domainEvent.findMany({ where: { id: { in: [id, other] } }, select: { status: true, relayedAt: true } });
  expect(rows.every((r) => r.status === 'RELAYED' && r.relayedAt !== null)).toBe(true);
  for (const e of [id, other]) await prisma.job.deleteMany({ where: { idempotencyKey: { startsWith: `${e}:` } } });
});

test('a stage move, its history row and its event commit together; a lost race writes none of them', async () => {
  const stamp = crypto.randomBytes(4).toString('hex');
  const person = (role: 'MENTOR' | 'MENTEE') =>
    prisma.user.create({ data: { email: `stage-tx-${role.toLowerCase()}-${stamp}@example.test`, password: 'x', fullName: `Stage ${role}`, role, orgId: a!.orgId, skills: [] } });
  const [mentor, mentee] = [await person('MENTOR'), await person('MENTEE')];
  const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, orgId: a!.orgId } });
  const facts = async () => ({
    stage: (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).pipelineStatus,
    history: await prisma.statusChange.count({ where: { relationId: relation.id } }),
    events: await prisma.domainEvent.count({ where: { subjectId: relation.id, name: 'pipeline.stage_change' } }),
  });
  try {
    const move = { relation, toStatus: 'APPROVAL_PENDING_220', actor: { id: mentor.id } };
    // An event that cannot be recorded takes the move with it.
    await expect(moveStage({ ...move, relation: { ...relation, orgId: 'no-such-org' } })).rejects.toThrow();
    expect(await facts()).toEqual({ stage: 'APPLICATION_100', history: 0, events: 0 });

    expect(await moveStage(move)).toBe(true);
    expect(await facts()).toEqual({ stage: 'APPROVAL_PENDING_220', history: 1, events: 1 });
    expect(await prisma.domainEvent.findFirstOrThrow({ where: { subjectId: relation.id } })).toMatchObject({ status: 'RELAYED', actorId: mentor.id, actorType: 'user' });

    // The record is no longer at the stage the caller read.
    expect(await moveStage(move)).toBe(false);
    expect(await facts()).toEqual({ stage: 'APPROVAL_PENDING_220', history: 1, events: 1 });
  } finally {
    const events = await prisma.domainEvent.findMany({ where: { subjectId: relation.id }, select: { id: true } });
    for (const e of events) await prisma.job.deleteMany({ where: { idempotencyKey: { startsWith: `${e.id}:` } } });
    await prisma.mentorshipRelation.delete({ where: { id: relation.id } });
    await prisma.user.deleteMany({ where: { id: { in: [mentor.id, mentee.id] } } });
  }
});
