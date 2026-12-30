import { test, expect } from '@playwright/test';
import crypto from 'crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';

// Handing a personal to-do to somebody else follows the rule that governs
// creating one on their list (src/lib/todoAccess.ts): a mentor's own mentees,
// an admin's own organisation. A goal's step stays inside the goal's pair.

const PASSWORD = 'TodoReach123!';

test.afterAll(async () => prisma.$disconnect());

test('reassigning a to-do keeps the reach rule that creating one has', { tag: '@smoke' }, async ({ playwright }) => {
  const s = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const orgA = await prisma.organization.create({ data: { name: `TR A ${s}`, slug: `tr-a-${s}`, plan: 'ENTERPRISE' } });
  const orgB = await prisma.organization.create({ data: { name: `TR B ${s}`, slug: `tr-b-${s}`, plan: 'ENTERPRISE' } });
  const mail = Object.fromEntries(
    ['admin', 'mentor', 'mentee', 'second', 'stranger', 'foreign'].map((k) => [k, uniqueEmail(`tr-${k}`).toLowerCase()])
  );
  const asMentor = await playwright.request.newContext();
  const asMentee = await playwright.request.newContext();
  const asAdmin = await playwright.request.newContext();
  const people: string[] = [];
  try {
    const admin = await seedUser(mail.admin, PASSWORD, 'ADMIN', 'TR Admin', orgA.id);
    await prisma.user.update({ where: { id: admin.id }, data: { adminLevel: 'ORG_ADMIN' } });
    const mentor = await seedUser(mail.mentor, PASSWORD, 'MENTOR', 'TR Mentor', orgA.id);
    const mentee = await seedUser(mail.mentee, PASSWORD, 'MENTEE', 'TR Mentee', orgA.id);
    const second = await seedUser(mail.second, PASSWORD, 'MENTEE', 'TR Second Mentee', orgA.id);
    const stranger = await seedUser(mail.stranger, PASSWORD, 'MENTEE', 'TR Stranger', orgA.id);
    const foreign = await seedUser(mail.foreign, PASSWORD, 'MENTEE', 'TR Foreign', orgB.id);
    people.push(admin.id, mentor.id, mentee.id, second.id, stranger.id, foreign.id);
    const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE', orgId: orgA.id } });
    await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: second.id, status: 'ACTIVE', orgId: orgA.id } });
    for (const [ctx, email] of [[asMentor, mail.mentor], [asMentee, mail.mentee], [asAdmin, mail.admin]] as const) {
      const signed = await signInViaApi(ctx, email, PASSWORD);
      expect(signed.ok, `sign-in failed: ${signed.error}`).toBe(true);
    }

    const write = async (ctx: typeof asMentor, title: string) => {
      const res = await ctx.post('/api/todos', { data: { title } });
      expect(res.status(), await res.text()).toBe(201);
      return (await prisma.projectTask.findFirstOrThrow({ where: { title: `${title}`, createdById: { in: people } } })).id;
    };
    const hand = (ctx: typeof asMentor, id: string, assigneeId: string) =>
      ctx.patch(`/api/project-tasks/${id}`, { data: { assigneeId } });
    const holder = async (id: string) => (await prisma.projectTask.findUniqueOrThrow({ where: { id } })).assigneeId;

    // A mentor: their own mentees, nobody else — in their organisation or out.
    const byMentor = await write(asMentor, `mentor line ${s}`);
    expect((await hand(asMentor, byMentor, foreign.id)).status()).toBe(403);
    expect((await hand(asMentor, byMentor, stranger.id)).status()).toBe(403);
    expect(await holder(byMentor)).toBe(mentor.id);
    expect((await hand(asMentor, byMentor, mentee.id)).status()).toBe(200);
    expect(await holder(byMentor)).toBe(mentee.id);

    // A mentee: nobody.
    const byMentee = await write(asMentee, `mentee line ${s}`);
    expect((await hand(asMentee, byMentee, stranger.id)).status()).toBe(403);
    expect(await holder(byMentee)).toBe(mentee.id);

    // An admin: their own organisation.
    const byAdmin = await write(asAdmin, `admin line ${s}`);
    expect((await hand(asAdmin, byAdmin, foreign.id)).status()).toBe(403);
    expect((await hand(asAdmin, byAdmin, stranger.id)).status()).toBe(200);

    // A goal's step: one of the pair, even where the reach rule would allow more.
    const goal = (await (await asMentor.post('/api/goals', { data: { relationId: rel.id, title: `Goal ${s}` } })).json()).goal;
    const step = (await (await asMentor.post(`/api/goals/${goal.id}/subtasks`, { data: { title: `Step ${s}` } })).json()).task;
    const outside = await hand(asMentor, step.id, second.id);
    expect(outside.status()).toBe(400);
    expect((await outside.json()).code).toBe('invalid_assignee');
    expect(await holder(step.id)).toBe(mentee.id);
    expect((await hand(asMentor, step.id, mentor.id)).status()).toBe(200);

    // Nobody out of reach was told anything.
    expect(await prisma.notification.count({ where: { userId: foreign.id } })).toBe(0);
  } finally {
    await Promise.all([asMentor.dispose(), asMentee.dispose(), asAdmin.dispose()]);
    await prisma.projectTask.deleteMany({ where: { OR: [{ assigneeId: { in: people } }, { createdById: { in: people } }] } });
    await prisma.goal.deleteMany({ where: { relation: { orgId: orgA.id } } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: orgA.id } });
    for (const e of Object.values(mail)) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
  }
});
