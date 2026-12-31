import { test, expect, request as playwrightRequest } from '@playwright/test';
import crypto from 'crypto';
import { prisma, cleanupByEmail, uniqueEmail, seedUser, setOrgFeature } from './helpers/db';
import { signInViaApi } from './helpers/auth';

/**
 * Program-scoped delegated admin (#1577). Two cohorts in one org; a
 * PROGRAM_ADMIN granted cohort A:
 *   • GET /api/mentorship lists cohort A's relation only — not cohort B's, not
 *     the cohort-less one (out of every program scope, deliberately);
 *   • opening or writing a cohort-B relation is a 403, not a silent no-op;
 *   • moving its own relation into cohort B (out of its reach) is refused;
 *   • the candidate and user lists and the /admin dashboard narrow the same
 *     way, and so do a person's page, the programme list and every analytics
 *     report built on relations; bulk edit (`user.write`, not in the tier) and
 *     the reports with nothing to narrow by stay a 403;
 *   • with zero grants the list is empty, and an ORG_ADMIN still reads all three.
 * The builders themselves are unit-tested in
 * scripts/test/authz-scope-program-admin.test.mjs.
 */

const PASSWORD = 'ProgScope123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function ctxFor(email: string) {
  const ctx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
  const res = await signInViaApi(ctx, email, PASSWORD);
  expect(res.ok, `sign-in failed for ${email}: ${res.error}`).toBe(true);
  return ctx;
}

const listedIds = async (ctx: Awaited<ReturnType<typeof ctxFor>>) => {
  const res = await ctx.get('/api/mentorship');
  expect(res.status()).toBe(200);
  return ((await res.json()).relations as { id: string }[]).map((r) => r.id).sort();
};

test('program admin: reads and writes only its granted cohort; cohort-less relations are out of scope', { tag: '@smoke' }, async () => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Prog scope ${stamp}`, slug: `prog-scope-${stamp}` } });
  const emails = ['ps-org', 'ps-prog', 'ps-mentor', 'ps-mentee-a', 'ps-mentee-b', 'ps-mentee-n'].map((p) => uniqueEmail(p).toLowerCase());
  const [orgEmail, progEmail, mentorEmail, aEmail, bEmail, nEmail] = emails;
  const orgAdmin = await seedUser(orgEmail, PASSWORD, 'ADMIN', 'Org Admin', org.id);
  const prog = await seedUser(progEmail, PASSWORD, 'ADMIN', 'Program Admin', org.id);
  await prisma.user.update({ where: { id: orgAdmin.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: prog.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
  const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Scope Mentor', org.id);
  const menteeA = await seedUser(aEmail, PASSWORD, 'MENTEE', `Mentee A ${stamp}`, org.id);
  const menteeB = await seedUser(bEmail, PASSWORD, 'MENTEE', `Mentee B ${stamp}`, org.id);
  const menteeN = await seedUser(nEmail, PASSWORD, 'MENTEE', `Mentee N ${stamp}`, org.id);
  const cohortA = await prisma.cohort.create({ data: { name: `Cohort A ${stamp}`, orgId: org.id } });
  const cohortB = await prisma.cohort.create({ data: { name: `Cohort B ${stamp}`, orgId: org.id } });
  const rel = (menteeId: string, cohortId: string | null) =>
    prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId, cohortId } });
  const rA = await rel(menteeA.id, cohortA.id);
  const rB = await rel(menteeB.id, cohortB.id);
  const rN = await rel(menteeN.id, null);
  await setOrgFeature(org.id, 'ADVANCED_ANALYTICS', true);
  const sources = await Promise.all(['A', 'B'].map((n) => prisma.source.create({ data: { name: `Source ${n} ${stamp}`, orgId: org.id } })));
  await prisma.user.update({ where: { id: menteeA.id }, data: { sourceId: sources[0].id } });
  await prisma.user.update({ where: { id: menteeB.id }, data: { sourceId: sources[1].id } });
  const skill = await prisma.skill.create({ data: { orgId: org.id, key: `ps${stamp}`, labelEn: 'Scope skill', labelTr: 'Scope skill', labelDe: 'Scope skill' } });
  await prisma.userSkill.createMany({ data: [menteeA.id, menteeB.id].map((userId) => ({ userId, skillId: skill.id })) });
  const day = new Date(new Date().toISOString().slice(0, 10));
  await prisma.programCost.createMany({
    data: [[cohortA.id, 1000], [cohortB.id, 2000], [null, 4000]].map(([cohortId, amountMinor]) => ({
      orgId: org.id, cohortId: cohortId as string | null, category: 'EVENT', label: 'Kick-off', amountMinor: amountMinor as number, currency: 'EUR', periodStart: day, periodEnd: day,
    })),
  });

  const ctxProg = await ctxFor(progEmail);
  const ctxOrg = await ctxFor(orgEmail);
  try {
    // Zero grants: an empty list, never the tenant.
    expect(await listedIds(ctxProg)).toEqual([]);
    expect((await ctxProg.get(`/api/mentorship/${rA.id}`)).status()).toBe(403);

    await prisma.adminScopeGrant.create({ data: { userId: prog.id, orgId: org.id, cohortId: cohortA.id, createdById: orgAdmin.id } });

    // Reads: cohort A only.
    expect(await listedIds(ctxProg)).toEqual([rA.id]);
    expect((await ctxProg.get(`/api/mentorship/${rA.id}`)).status()).toBe(200);
    expect((await ctxProg.get(`/api/mentorship/${rB.id}`)).status()).toBe(403);
    expect((await ctxProg.get(`/api/mentorship/${rN.id}`)).status()).toBe(403);

    // Writes: in scope succeeds, out of scope is a 403 and changes nothing.
    expect((await ctxProg.put(`/api/mentorship/${rA.id}`, { data: { expectedMeetingIntervalWeeks: 3 } })).status()).toBe(200);
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: rA.id } })).expectedMeetingIntervalWeeks).toBe(3);
    expect((await ctxProg.put(`/api/mentorship/${rB.id}`, { data: { expectedMeetingIntervalWeeks: 3 } })).status()).toBe(403);
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: rB.id } })).expectedMeetingIntervalWeeks).toBeNull();

    // Handing its relation to a cohort it does not hold, or stripping the cohort.
    for (const cohortId of [cohortB.id, null]) {
      const moved = await ctxProg.put(`/api/mentorship/${rA.id}`, { data: { cohortId } });
      expect(moved.status()).toBe(403);
      expect((await moved.json()).code).toBe('outside_scope');
    }
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: rA.id } })).cohortId).toBe(cohortA.id);

    // The candidate and people lists: cohort A's mentee (and the mentor of a
    // relation inside the grant) only.
    const cands = await ctxProg.get('/api/candidates?all=1');
    expect(cands.status()).toBe(200);
    expect(((await cands.json()).candidates as { id: string }[]).map((c) => c.id)).toEqual([menteeA.id]);
    const users = await ctxProg.get('/api/users');
    expect(users.status()).toBe(200);
    expect(((await users.json()).users as { id: string }[]).map((u) => u.id).sort()).toEqual([mentor.id, menteeA.id].sort());

    // Bulk edit asks `user.write`, which the PROGRAM_ADMIN tier does not hold
    // (authzRule.ts) — refused for every id, its own cohort's included.
    const bulk = await ctxProg.post('/api/admin/candidates/bulk', { data: { candidateIds: [menteeA.id], action: 'deactivate' } });
    expect(bulk.status()).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: menteeA.id } })).isActive).toBe(true);

    // The server-rendered dashboard lists its own programme's people only.
    const dash = await (await ctxProg.get('/admin')).text();
    expect(dash).toContain(`Mentee A ${stamp}`);
    expect(dash).not.toContain(`Mentee B ${stamp}`);
    expect(dash).not.toContain(`Mentee N ${stamp}`);

    // The analytics overview counts its programme only — relations, signups,
    // the programme picker — and so does every report below.
    const progStats = await ctxProg.get('/api/admin/analytics');
    expect(progStats.status()).toBe(200);
    const ps = await progStats.json();
    expect(ps.totalRelations).toBe(1);
    expect(ps.programs.map((p: { id: string }) => p.id)).toEqual([cohortA.id]);
    expect(ps.signupFunnel[0].registered).toBe(2); // mentee A and the mentor, nobody else of the org
    const orgStats = await (await ctxOrg.get('/api/admin/analytics')).json();
    expect(orgStats.totalRelations).toBe(3);
    expect(orgStats.programs.map((p: { id: string }) => p.id).sort()).toEqual([cohortA.id, cohortB.id].sort());
    // Aging and funnel narrow the same way (an always-on programme filter):
    // the waiting list holds cohort A's candidate only, and mentor capacity —
    // a mentor's load across every pairing — is withheld from the tier.
    const progAging = await ctxProg.get('/api/admin/analytics/aging');
    expect(progAging.status()).toBe(200);
    expect(((await progAging.json()).oldestStuck as { menteeId: string }[]).map((r) => r.menteeId)).toEqual([menteeA.id]);
    const orgAging = await (await ctxOrg.get('/api/admin/analytics/aging')).json();
    expect((orgAging.oldestStuck as { menteeId: string }[]).map((r) => r.menteeId).sort()).toEqual([menteeA.id, menteeB.id, menteeN.id].sort());
    const progFunnel = await ctxProg.get('/api/admin/analytics/funnel');
    expect(progFunnel.status()).toBe(200);
    expect((await progFunnel.json()).capacity).toEqual([]);
    expect(((await (await ctxOrg.get('/api/admin/analytics/funnel')).json()).capacity as { id: string }[]).some((m) => m.id === mentor.id)).toBe(true);
    // Every other relation-based report narrows the same way.
    const [progPrograms, progExec, progForecast, progSources, progScore, progAttendance, progSkills, progRoi] = await Promise.all(
      ['programs', 'executive', 'forecast', 'sources', 'scorecard', 'attendance', 'skills-gap', 'roi'].map(async (r) => {
        const res = await ctxProg.get(`/api/admin/analytics/${r}`);
        expect(res.status(), r).toBe(200);
        return res.json();
      }),
    );
    expect(progPrograms.programs.map((p: { id: string; total: number }) => [p.id, p.total])).toEqual([[cohortA.id, 1]]);
    expect(progPrograms.unassigned.total).toBe(0);
    expect(progExec.engagement.at(-1).denominator).toBe(1);
    expect(progExec.cohorts.map((c: { id: string }) => c.id)).toEqual([cohortA.id]);
    expect(progForecast.capacity).toBeNull(); // the org's seats, not a programme's
    expect(progSources.sources.map((r: { name: string }) => r.name)).toEqual([`Source A ${stamp}`]);
    expect(progSources.unsourced).toBe(0);
    const row = (rows: { key: string; basis?: number }[], key: string) => rows.find((r) => r.key === key)?.basis;
    expect(row(progScore.rows, 'matchRate')).toBe(1);
    expect(row(progScore.rows, 'activation')).toBe(0); // invitations carry no programme
    expect(progAttendance.attendance.activePairs).toBe(1);
    expect(progSkills.supplyPeople).toBe(1);
    // Cost lines: its own programme's, never another's or the org-wide one.
    expect(progRoi.costsByCategory).toEqual([{ category: 'EVENT', amountMinor: 1000, lines: 1 }]);
    // Another programme's id reads like a missing one.
    for (const r of ['executive', 'roi', 'skills-gap']) {
      expect((await ctxProg.get(`/api/admin/analytics/${r}?cohortId=${cohortB.id}`)).status(), r).toBe(404);
      expect((await ctxProg.get(`/api/admin/analytics/${r}?cohortId=${cohortA.id}`)).status(), r).toBe(200);
    }
    // The endings: one completed pair in each cohort, only A's is counted.
    await prisma.mentorshipRelation.updateMany({ where: { id: { in: [rA.id, rB.id] } }, data: { status: 'COMPLETED', lifecycleState: 'COMPLETED', completedAt: new Date() } });
    const outcomeOf = async (ctx: typeof ctxProg) => (await (await ctx.get('/api/admin/analytics/outcomes')).json()).overall.eligible;
    const endedOf = async (ctx: typeof ctxProg) => (await (await ctx.get('/api/admin/analytics/closure')).json()).relations;
    expect([await outcomeOf(ctxProg), await outcomeOf(ctxOrg)]).toEqual([1, 2]);
    expect([await endedOf(ctxProg), await endedOf(ctxOrg)]).toEqual([1, 2]);
    await prisma.mentorshipRelation.updateMany({ where: { id: { in: [rA.id, rB.id] } }, data: { status: 'ACTIVE', lifecycleState: 'ACTIVE', completedAt: null } });
    // The same numbers for the org admin are the whole org's.
    const orgPrograms = await (await ctxOrg.get('/api/admin/analytics/programs')).json();
    expect(orgPrograms.programs).toHaveLength(2);
    expect(orgPrograms.unassigned.total).toBe(1);
    expect(((await (await ctxOrg.get('/api/admin/analytics/sources')).json()).sources as unknown[]).length).toBe(2);
    // What cannot be narrowed stays refused: suggestions, surveys, the benchmark.
    for (const r of ['match-quality', 'surveys', 'benchmark']) expect((await ctxProg.get(`/api/admin/analytics/${r}`)).status(), r).toBe(403);

    // The programme list, and the people pages: a person inside the grant opens
    // with the granted relations only, anyone else reads as missing.
    expect(((await (await ctxProg.get('/api/cohorts')).json()).cohorts as { id: string; interns: number }[]).map((c) => [c.id, c.interns])).toEqual([[cohortA.id, 1]]);
    const person = await ctxProg.get(`/api/users/${menteeA.id}`);
    expect(person.status()).toBe(200);
    expect((await person.json()).user.menteeRelations.map((r: { id: string }) => r.id)).toEqual([rA.id]);
    expect((await (await ctxProg.get(`/api/users/${mentor.id}`)).json()).user.mentorRelations.map((r: { id: string }) => r.id)).toEqual([rA.id]);
    expect((await (await ctxOrg.get(`/api/users/${mentor.id}`)).json()).user.mentorRelations).toHaveLength(3);
    for (const outsider of [menteeB.id, menteeN.id, orgAdmin.id]) expect((await ctxProg.get(`/api/users/${outsider}`)).status()).toBe(404);
    // Duplicate detection reads every candidate of the org, so it has no grant
    // narrowing and asks without `listing`: refused (`unscoped_subject`). Merge
    // asks `user.merge`, which the tier does not hold.
    expect((await ctxProg.get('/api/admin/duplicates')).status()).toBe(403);
    expect((await ctxProg.post('/api/admin/duplicates/merge', { data: { keepId: menteeA.id, mergeId: menteeB.id } })).status()).toBe(403);
    expect((await ctxProg.get('/api/admin/analytics/narrative')).status()).toBe(403);

    // The org admin is unaffected.
    expect(await listedIds(ctxOrg)).toEqual([rA.id, rB.id, rN.id].sort());
    const orgCands = ((await (await ctxOrg.get('/api/candidates?all=1')).json()).candidates as { id: string }[]).map((c) => c.id);
    expect(orgCands.sort()).toEqual([menteeA.id, menteeB.id, menteeN.id].sort());
  } finally {
    await ctxProg.dispose();
    await ctxOrg.dispose();
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.programCost.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.source.deleteMany({ where: { orgId: org.id } });
    await prisma.skill.deleteMany({ where: { orgId: org.id } });
    await prisma.orgEntitlement.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.auditLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

/**
 * One thing at a time: the per-relation routes whose rule is "an admin, or one
 * of the pair". A PROGRAM_ADMIN is that admin inside its grants only — another
 * programme's goals, minutes, threads, meetings, to-dos and files are closed by
 * id — and its own programme's pages open, reads and writes.
 */
test('program admin: another programme’s records are closed by id, its own open', { tag: '@smoke' }, async () => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Prog reach ${stamp}`, slug: `prog-reach-${stamp}` } });
  const emails = ['pr-org', 'pr-prog', 'pr-mentor', 'pr-mentee-a', 'pr-mentee-b'].map((p) => uniqueEmail(p).toLowerCase());
  const orgAdmin = await seedUser(emails[0], PASSWORD, 'ADMIN', 'Org Admin', org.id);
  const prog = await seedUser(emails[1], PASSWORD, 'ADMIN', 'Program Admin', org.id);
  await prisma.user.update({ where: { id: orgAdmin.id }, data: { adminLevel: 'ORG_ADMIN' } });
  const feedToken = crypto.randomBytes(16).toString('hex');
  await prisma.user.update({ where: { id: prog.id }, data: { adminLevel: 'PROGRAM_ADMIN', icsFeedToken: feedToken } });
  const mentor = await seedUser(emails[2], PASSWORD, 'MENTOR', 'Reach Mentor', org.id);
  const at = new Date(Date.now() + 3 * 86_400_000);
  const monday = new Date(Date.UTC(2026, 0, 5));

  /** One programme with one pair and one of everything that hangs off it. */
  const seedSide = async (side: 'A' | 'B', email: string) => {
    const mentee = await seedUser(email, PASSWORD, 'MENTEE', `Mentee ${side} ${stamp}`, org.id);
    const cohort = await prisma.cohort.create({ data: { name: `Cohort ${side} ${stamp}`, orgId: org.id } });
    const project = await prisma.project.create({ data: { name: `Project ${side} ${stamp}`, orgId: org.id, ownerType: 'MENTOR', ownerUserId: mentor.id } });
    const rel = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, cohortId: cohort.id, projectId: project.id } });
    const goal = await prisma.goal.create({ data: { relationId: rel.id, title: `Goal ${side}`, createdByRole: 'MENTOR', createdById: mentor.id } });
    const note = await prisma.sessionNote.create({ data: { relationId: rel.id, body: `Minutes ${side}`, createdById: mentor.id } });
    const agenda = await prisma.sessionAgenda.create({ data: { relationId: rel.id, createdById: mentor.id } });
    await prisma.weeklyReport.create({ data: { orgId: org.id, relationId: rel.id, weekStart: monday, summary: `Week ${side}`, status: 'SUBMITTED' } });
    const todo = await prisma.projectTask.create({ data: { title: `Todo ${side}`, assigneeId: mentee.id, createdById: mentor.id } });
    const meeting = await prisma.meeting.create({ data: { title: `Meeting ${side} ${stamp}`, relationId: rel.id, createdById: mentor.id, rsvpToken: crypto.randomBytes(16).toString('hex'), scheduledAt: at } });
    const conversation = await prisma.conversation.create({
      data: { type: 'DIRECT', participants: { create: [{ userId: mentor.id }, { userId: mentee.id }] } },
    });
    await prisma.message.create({ data: { conversationId: conversation.id, relationId: rel.id, senderId: mentor.id, body: `Hello ${side}` } });
    const file = { filename: 'a.pdf', contentType: 'application/pdf', size: 4, data: Buffer.from('%PDF') };
    const doc = await prisma.document.create({ data: { ...file, uploaderId: mentee.id, ownerId: mentee.id, title: `Doc ${side}` } });
    await prisma.cvFile.create({ data: { ...file, userId: mentee.id } });
    return { mentee, cohort, project, rel, goal, note, agenda, todo, meeting, conversation, doc };
  };
  const a = await seedSide('A', emails[3]);
  const b = await seedSide('B', emails[4]);
  await prisma.adminScopeGrant.create({ data: { userId: prog.id, orgId: org.id, cohortId: a.cohort.id, createdById: orgAdmin.id } });

  const ctxProg = await ctxFor(emails[1]);
  const ctxOrg = await ctxFor(emails[0]);
  type Side = typeof a;
  const reads: Array<[string, (s: Side) => string]> = [
    ['goals', (s) => `/api/goals?relationId=${s.rel.id}`],
    ['minutes', (s) => `/api/session-notes?relationId=${s.rel.id}`],
    ['one note', (s) => `/api/session-notes/${s.note.id}`],
    ['agendas', (s) => `/api/agendas?relationId=${s.rel.id}`],
    ['one agenda', (s) => `/api/agendas/${s.agenda.id}`],
    ['weekly reports', (s) => `/api/weekly-reports?relationId=${s.rel.id}`],
    ['weekly report print', (s) => `/weekly-reports/print?relationId=${s.rel.id}`],
    ['to-dos', (s) => `/api/todos?userId=${s.mentee.id}`],
    ['thread', (s) => `/api/messages?relationId=${s.rel.id}`],
    ['conversation', (s) => `/api/messages?conversationId=${s.conversation.id}`],
    ['documents', (s) => `/api/documents?userId=${s.mentee.id}`],
    ['one document', (s) => `/api/documents/${s.doc.id}`],
    ['CV', (s) => `/api/cv/${s.mentee.id}`],
    ['person card', (s) => `/api/people/${s.mentee.id}/card`],
    ['project', (s) => `/api/projects/${s.project.id}`],
    ['standing meeting', (s) => `/api/meeting-series?relationId=${s.rel.id}`],
    ['project meeting', (s) => `/api/meeting-series?projectId=${s.project.id}`],
    ['suggested times', (s) => `/api/meetings/suggested-times?relationId=${s.rel.id}`],
    ['cadence', (s) => `/api/mentorship/${s.rel.id}/cadence`],
    ['lifecycle', (s) => `/api/mentorship/${s.rel.id}/lifecycle`],
    ['skills', (s) => `/api/mentorship/${s.rel.id}/skills`],
    ['evaluations', (s) => `/api/evaluations?relationId=${s.rel.id}`],
    ['mentor notes', (s) => `/api/relation-notes?relationId=${s.rel.id}`],
    ['journey', (s) => `/api/journey?relationId=${s.rel.id}`],
    ['kudos', (s) => `/api/kudos?relationId=${s.rel.id}`],
  ];
  const patches: Array<[string, (s: Side) => string, object]> = [
    ['goal', (s) => `/api/goals/${s.goal.id}`, { status: 'DONE' }],
    ['to-do', (s) => `/api/project-tasks/${s.todo.id}`, { done: true }],
    ['meeting', (s) => `/api/meetings/${s.meeting.id}`, { title: 'Renamed' }],
  ];
  const posts: Array<[string, (s: Side) => string, (s: Side) => object]> = [
    ['mentor note', () => '/api/relation-notes', (s) => ({ relationId: s.rel.id, body: 'Seen' })],
    ['interaction', () => '/api/interactions', (s) => ({ relationId: s.rel.id, type: 'Feedback', date: new Date().toISOString(), notes: 'Seen' })],
    ['stage history', () => '/api/status-changes', (s) => ({ relationId: s.rel.id, fromStatus: 'APPLICATION_100', toStatus: 'APPROVAL_PENDING_220', createdAt: new Date().toISOString() })],
  ];
  try {
    for (const [name, url] of reads) {
      expect.soft((await ctxOrg.get(url(b))).status(), `org admin reads ${name}`).toBe(200);
      expect.soft((await ctxProg.get(url(a))).status(), `own programme: ${name}`).toBe(200);
      expect.soft([403, 404], `another programme: ${name}`).toContain((await ctxProg.get(url(b))).status());
    }
    for (const [name, url, data] of patches) {
      expect.soft([403, 404], `another programme: ${name}`).toContain((await ctxProg.patch(url(b), { data })).status());
      expect.soft((await ctxProg.patch(url(a), { data })).status(), `own programme: ${name}`).toBe(200);
    }
    expect(await prisma.meeting.findUniqueOrThrow({ where: { id: b.meeting.id } })).toMatchObject({ title: `Meeting B ${stamp}` });
    for (const [name, url, data] of posts) {
      expect.soft([403, 404], `another programme: ${name}`).toContain((await ctxProg.post(url(b), { data: data(b) })).status());
      expect.soft([200, 201], `own programme: ${name}`).toContain((await ctxProg.post(url(a), { data: data(a) })).status());
    }

    // A standing meeting, on a pair and on a project: its own, never another programme's (#4921).
    const series = (parent: object) => ({ data: { ...parent, title: 'Weekly', daysOfWeek: [1], timeOfDay: '10:00', timeZone: 'Europe/Berlin' } });
    for (const pick of [(s: Side) => ({ relationId: s.rel.id }), (s: Side) => ({ projectId: s.project.id })]) {
      expect.soft([403, 404]).toContain((await ctxProg.post('/api/meeting-series', series(pick(b)))).status());
      expect.soft([200, 201]).toContain((await ctxProg.post('/api/meeting-series', series(pick(a)))).status());
    }

    // The lists: its own programme's meetings, calendar, health and calendar feed.
    const meetings = (await (await ctxProg.get('/api/meetings')).json()).meetings as { id: string }[];
    expect(meetings.map((m) => m.id)).toEqual([a.meeting.id]);
    const events = (await (await ctxProg.get('/api/calendar-events')).json()).events as { id: string }[];
    expect(events.map((e) => e.id).filter((id) => id.startsWith('meeting-'))).toEqual([`meeting-${a.meeting.id}`]);
    const health = (await (await ctxProg.get(`/api/relation-health?ids=${a.rel.id},${b.rel.id}`)).json()).health;
    expect(Object.keys(health)).toEqual([a.rel.id]);
    const feed = await (await ctxProg.get(`/api/calendar/feed/${feedToken}`)).text();
    expect(feed).toContain('Renamed');
    expect(feed).not.toContain('Meeting B');
    expect((await (await ctxOrg.get('/api/meetings')).json()).meetings).toHaveLength(2);

    // Scheduling: the pair of the other programme is dropped like a missing one.
    const planned = await ctxProg.post('/api/meetings', { data: { relationIds: [a.rel.id, b.rel.id], title: 'Check-in' } });
    expect(planned.ok()).toBe(true);
    expect(await prisma.meeting.count({ where: { relationId: a.rel.id } })).toBe(2);
    expect(await prisma.meeting.count({ where: { relationId: b.rel.id } })).toBe(1);

    // A seat is a seat: as the mentor of a cohort-B pair it is one of the two.
    await prisma.mentorshipRelation.update({ where: { id: b.rel.id }, data: { mentorId: prog.id } });
    expect((await ctxProg.get(`/api/goals?relationId=${b.rel.id}`)).status()).toBe(200);
    expect((await ctxProg.get(`/api/session-notes/${b.note.id}`)).status()).toBe(200);
  } finally {
    await ctxProg.dispose();
    await ctxOrg.dispose();
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.conversation.deleteMany({ where: { id: { in: [a.conversation.id, b.conversation.id] } } });
    await prisma.projectTask.deleteMany({ where: { id: { in: [a.todo.id, b.todo.id] } } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.project.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.auditLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('program admin: applications, candidate messages, document reviews and group sessions of its own programmes only', async () => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Prog hiring ${stamp}`, slug: `prog-hiring-${stamp}` } });
  const emails = ['ph-org', 'ph-prog', 'ph-mentor', 'ph-mentee-a', 'ph-mentee-b', 'ph-company'].map((p) => uniqueEmail(p).toLowerCase());
  const orgAdmin = await seedUser(emails[0], PASSWORD, 'ADMIN', 'Org Admin', org.id);
  const prog = await seedUser(emails[1], PASSWORD, 'ADMIN', 'Program Admin', org.id);
  await prisma.user.update({ where: { id: orgAdmin.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: prog.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
  const mentor = await seedUser(emails[2], PASSWORD, 'MENTOR', 'Hiring Mentor', org.id);
  const company = await prisma.company.create({ data: { name: `Employer ${stamp}`, orgId: org.id } });
  const strange = await prisma.company.create({ data: { name: `Unreached ${stamp}`, orgId: org.id } });
  const employer = await seedUser(emails[5], PASSWORD, 'COMPANY', 'Employer', org.id);
  await prisma.user.update({ where: { id: employer.id }, data: { companyId: company.id } });
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Role ${stamp}`, status: 'OPEN', openings: 1 } });
  const requirement = await prisma.documentRequirement.create({ data: { orgId: org.id, key: 'contract', labels: { en: 'Contract' } } });
  const startsAt = new Date(Date.now() + 5 * 86_400_000);
  const session = (title: string, programId: string | null) =>
    prisma.programEvent.create({ data: { orgId: org.id, programId, title, startsAt, timeZone: 'Europe/Berlin', durationMinutes: 60, hostId: mentor.id, createdById: mentor.id, audience: 'ALL', publishedAt: new Date() } });

  const seedSide = async (side: 'A' | 'B', email: string) => {
    const mentee = await seedUser(email, PASSWORD, 'MENTEE', `Mentee ${side} ${stamp}`, org.id);
    const cohort = await prisma.cohort.create({ data: { name: `Cohort ${side} ${stamp}`, orgId: org.id } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, cohortId: cohort.id, companyId: company.id } });
    const application = await prisma.application.create({ data: { orgId: org.id, requisitionId: role.id, companyId: company.id, menteeId: mentee.id } });
    const outreach = await prisma.candidateOutreach.create({ data: { orgId: org.id, companyId: company.id, menteeId: mentee.id, requestedById: employer.id, firstMessage: `Hello ${side}` } });
    const doc = await prisma.document.create({
      data: {
        filename: 'a.pdf', contentType: 'application/pdf', size: 4, data: Buffer.from('%PDF'), uploaderId: mentee.id, ownerId: mentee.id, title: `Doc ${side}`,
        requirementId: requirement.id, reviewStatus: 'PENDING', reviews: { create: { orgId: org.id, step: 1, reviewerRole: 'ADMIN' } },
      },
    });
    const event = await session(`Session ${side}`, cohort.id);
    return { mentee, cohort, application, outreach, doc, event };
  };
  const a = await seedSide('A', emails[3]);
  const b = await seedSide('B', emails[4]);
  const open = await session('Session for all', null);
  await prisma.adminScopeGrant.create({ data: { userId: prog.id, orgId: org.id, cohortId: a.cohort.id, createdById: orgAdmin.id } });

  const ctxProg = await ctxFor(emails[1]);
  const ctxOrg = await ctxFor(emails[0]);
  const ids = async (ctx: typeof ctxProg, url: string, key: string) => {
    const res = await ctx.get(url);
    expect(res.status(), url).toBe(200);
    return ((await res.json())[key] as { id: string }[]).map((r) => r.id).sort();
  };
  try {
    expect.soft(await ids(ctxProg, '/api/applications', 'applications')).toEqual([a.application.id]);
    expect.soft(await ids(ctxOrg, '/api/applications', 'applications')).toEqual([a.application.id, b.application.id].sort());
    expect.soft(await ids(ctxProg, '/api/company/outreach', 'requests')).toEqual([a.outreach.id]);
    expect.soft(await ids(ctxOrg, '/api/company/outreach', 'requests')).toEqual([a.outreach.id, b.outreach.id].sort());
    expect.soft(await ids(ctxProg, '/api/events', 'events')).toEqual([a.event.id, open.id].sort());
    expect.soft(await ids(ctxOrg, '/api/events', 'events')).toHaveLength(3);

    const move = (id: string) => ctxProg.patch(`/api/applications/${id}/stage`, { data: { toStage: 'SCREENING', expectedStage: 'APPLIED' } });
    expect.soft((await move(b.application.id)).status()).toBe(404);
    expect.soft((await move(a.application.id)).status()).toBe(200);
    expect.soft((await prisma.application.findUniqueOrThrow({ where: { id: b.application.id } })).stage).toBe('APPLIED');

    const decide = (id: string) => ctxProg.post(`/api/documents/${id}/review`, { data: { step: 1, decision: 'APPROVED' } });
    expect.soft((await decide(b.doc.id)).status()).toBe(404);
    expect.soft((await decide(a.doc.id)).status()).toBe(200);
    expect.soft((await prisma.document.findUniqueOrThrow({ where: { id: b.doc.id } })).reviewStatus).toBe('PENDING');

    // Group sessions: its own programme's it runs; one open to everybody it sees, and leaves alone.
    const rename = (id: string) => ctxProg.patch(`/api/events/${id}`, { data: { title: 'Renamed' } });
    expect.soft((await rename(a.event.id)).status()).toBe(200);
    expect.soft((await rename(b.event.id)).status()).toBe(404);
    expect.soft((await rename(open.id)).status()).toBe(404);
    const publish = (programId?: string) =>
      ctxProg.post('/api/events', { data: { title: 'New', startsAt: startsAt.toISOString(), timeZone: 'Europe/Berlin', durationMinutes: 60, audience: 'ALL', location: 'Room 1', ...(programId ? { programId } : {}) } });
    expect.soft((await publish(b.cohort.id)).status()).toBe(403);
    expect.soft((await publish()).status()).toBe(403);
    expect.soft((await publish(a.cohort.id)).status()).toBe(201);

    // The account page is a server read of its own: the granted relation only, and no account out of reach.
    const account = async (ctx: typeof ctxProg, id: string) => {
      const res = await ctx.get(`/admin/companies/${id}`);
      return { status: res.status(), html: await res.text() };
    };
    const mine = await account(ctxProg, company.id);
    expect.soft(mine.status).toBe(200);
    expect.soft(mine.html).toContain(`Mentee A ${stamp}`);
    expect.soft(mine.html).not.toContain(`Mentee B ${stamp}`);
    expect.soft((await account(ctxProg, strange.id)).status).toBe(404);
    expect.soft((await account(ctxOrg, company.id)).html).toContain(`Mentee B ${stamp}`);
    expect.soft((await account(ctxOrg, strange.id)).status).toBe(200);
  } finally {
    await ctxProg.dispose();
    await ctxOrg.dispose();
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.programEvent.deleteMany({ where: { orgId: org.id } });
    await prisma.document.deleteMany({ where: { id: { in: [a.doc.id, b.doc.id] } } });
    await prisma.documentRequirement.deleteMany({ where: { orgId: org.id } });
    await prisma.candidateOutreach.deleteMany({ where: { orgId: org.id } });
    await prisma.application.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.auditLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
