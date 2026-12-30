import { test, expect, request as playwrightRequest } from '@playwright/test';
import crypto from 'crypto';
import { prisma, cleanupByEmail, uniqueEmail, seedUser } from './helpers/db';
import { signInViaApi } from './helpers/auth';

/**
 * An OBSERVER admin reads everything and changes nothing. The routes that ask
 * "an admin of the tenant, or one of the two seats" never read the tier; the
 * refusal is central (src/lib/readOnlyTierRule.ts, applied in src/middleware.ts):
 *   • every write to the organisation's records is a 403 `permission_denied`
 *     that leaves the row alone and an `authz.capability_denied` entry behind;
 *   • reading the same records, and the observer's own profile, to-do list and
 *     conversation, keep working;
 *   • an ORG_ADMIN makes the very same writes.
 * The path rule itself is unit-tested in scripts/test/read-only-tier.test.mjs.
 */

const PASSWORD = 'Observer123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function ctxFor(email: string) {
  const ctx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
  const res = await signInViaApi(ctx, email, PASSWORD);
  expect(res.ok, `sign-in failed for ${email}: ${res.error}`).toBe(true);
  return ctx;
}

test('an observer admin reads the records and changes none of them', { tag: '@smoke' }, async () => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Observer ${stamp}`, slug: `observer-${stamp}` } });
  const emails = ['ob-org', 'ob-obs', 'ob-mentor', 'ob-mentee'].map((p) => uniqueEmail(p).toLowerCase());
  const orgAdmin = await seedUser(emails[0], PASSWORD, 'ADMIN', 'Org Admin', org.id);
  const observer = await seedUser(emails[1], PASSWORD, 'ADMIN', 'Observer', org.id);
  await prisma.user.update({ where: { id: orgAdmin.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: observer.id }, data: { adminLevel: 'OBSERVER' } });
  const mentor = await seedUser(emails[2], PASSWORD, 'MENTOR', 'Ob Mentor', org.id);
  const mentee = await seedUser(emails[3], PASSWORD, 'MENTEE', 'Ob Mentee', org.id);
  const project = await prisma.project.create({ data: { name: `Project ${stamp}`, orgId: org.id, ownerType: 'MENTOR', ownerUserId: mentor.id } });
  const rel = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, projectId: project.id } });
  const goal = await prisma.goal.create({ data: { relationId: rel.id, title: 'Goal', createdByRole: 'MENTOR', createdById: mentor.id } });
  const agenda = await prisma.sessionAgenda.create({ data: { relationId: rel.id, createdById: mentor.id } });
  const todo = await prisma.projectTask.create({ data: { title: 'Theirs', assigneeId: mentee.id, createdById: mentor.id } });
  const meeting = await prisma.meeting.create({
    data: { title: 'Meeting', relationId: rel.id, createdById: mentor.id, rsvpToken: crypto.randomBytes(16).toString('hex'), scheduledAt: new Date(Date.now() + 3 * 86_400_000) },
  });
  const company = await prisma.company.create({ data: { name: `Company ${stamp}`, orgId: org.id } });
  const message = await prisma.message.create({ data: { relationId: rel.id, senderId: mentor.id, body: 'Hello' } });

  const obs = await ctxFor(emails[1]);
  const admin = await ctxFor(emails[0]);
  const writes: Array<[string, 'post' | 'patch' | 'put', string, object]> = [
    ['add a goal', 'post', '/api/goals', { relationId: rel.id, title: 'Added' }],
    ['close a goal', 'patch', `/api/goals/${goal.id}`, { status: 'DONE' }],
    ['add an agenda', 'post', '/api/agendas', { relationId: rel.id }],
    ['rename a meeting', 'patch', `/api/meetings/${meeting.id}`, { title: 'Renamed' }],
    ['rename a project', 'put', `/api/projects/${project.id}`, { name: `Renamed ${stamp}` }],
    ['add a project task', 'post', `/api/projects/${project.id}/tasks`, { title: 'Task' }],
    ['add a company contact', 'post', `/api/companies/${company.id}/contacts`, { name: 'Contact' }],
    // Areas that stay open for the observer's own rows: refused in the route.
    ['tick somebody else’s to-do', 'patch', `/api/project-tasks/${todo.id}`, { done: true }],
    ['put a line on somebody’s list', 'post', '/api/todos', { title: 'Do it', assigneeId: mentee.id }],
    ['post into a pair’s thread', 'post', '/api/messages', { relationId: rel.id, body: 'Hi' }],
    ['react in a pair’s thread', 'post', `/api/messages/${message.id}/reactions`, { emoji: '👍' }],
  ];
  try {
    for (const url of [`/api/goals?relationId=${rel.id}`, `/api/agendas/${agenda.id}`, `/api/todos?userId=${mentee.id}`, `/api/messages?relationId=${rel.id}`, `/api/projects/${project.id}`, `/api/companies/${company.id}/contacts`]) {
      expect.soft((await obs.get(url)).status(), `observer reads ${url}`).toBe(200);
    }
    for (const [name, method, url, data] of writes) {
      expect.soft((await obs[method](url, { data })).status(), `observer: ${name}`).toBe(403);
    }
    expect.soft(await prisma.goal.findMany({ where: { relationId: rel.id }, select: { title: true, status: true } })).toEqual([{ title: 'Goal', status: goal.status }]);
    expect.soft((await prisma.meeting.findUniqueOrThrow({ where: { id: meeting.id } })).title).toBe('Meeting');
    expect.soft((await prisma.projectTask.findUniqueOrThrow({ where: { id: todo.id } })).done).toBe(false);
    expect.soft(await prisma.message.count({ where: { relationId: rel.id } })).toBe(1);

    // The central refusal: its shape, its request id and its audit row.
    const refused = await obs.post('/api/goals', { data: { relationId: rel.id, title: 'Added' } });
    expect((await refused.json()).code).toBe('permission_denied');
    expect(refused.headers()['x-request-id']).toBeTruthy();
    const denial = await prisma.activityLog.findFirst({ where: { action: 'authz.capability_denied', actorId: observer.id, targetId: '/api/goals' } });
    expect(denial?.detail).toContain('ADMIN/OBSERVER');

    // Their own things are theirs.
    expect((await obs.post('/api/todos', { data: { title: 'Mine' } })).ok()).toBe(true);
    const mine = await prisma.projectTask.findFirstOrThrow({ where: { assigneeId: observer.id } });
    expect((await obs.patch(`/api/project-tasks/${mine.id}`, { data: { done: true } })).status()).toBe(200);
    expect((await obs.post('/api/profile/timezone', { data: { timezone: 'Europe/Berlin' } })).ok()).toBe(true);

    // The same writes from an ORG_ADMIN.
    for (const [name, method, url, data] of writes) {
      expect.soft((await admin[method](url, { data })).ok(), `org admin: ${name}`).toBe(true);
    }
  } finally {
    await obs.dispose();
    await admin.dispose();
    await prisma.projectTask.deleteMany({ where: { OR: [{ projectId: project.id }, { assigneeId: { in: [mentee.id, observer.id] } }] } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.project.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.auditLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
