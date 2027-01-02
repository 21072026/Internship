import { test, expect, type APIRequestContext } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAsFreshUser, signInViaApi } from './helpers/auth';
import { companyInterestScopeKey } from '@/lib/companyInterests';
import { freshIp } from './helpers/rateLimit';

// The interview loop closes (#1844): a company asks, the programme approves,
// an approver turns the approval into a real Meeting on a named clock, the
// company's interviewer is invited as a guest with no account, the company
// sees the confirmed time, and a cancellation takes the meeting off the
// calendars without deleting it. Everything decided here is decided by the
// server: who may schedule, which slots count, and that two concurrent
// schedules produce one meeting.

const PW = 'InterviewLoop123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
const emails = {
  admin: uniqueEmail('loop-admin'),
  company: uniqueEmail('loop-company'),
  mentor: uniqueEmail('loop-mentor'),
  mentee: uniqueEmail('loop-mentee'),
};
const guestEmail = `interviewer-${stamp}@guest.example.com`;
const SLOT_A = '2036-03-10T09:00:00.000Z';
const SLOT_B = '2036-03-11T13:30:00.000Z';
let org: { id: string };
let company: { id: string };
let adminUser: { id: string };
let mentorUser: { id: string };
let menteeUser: { id: string };
let relation: { id: string };
let req: { id: string };
let req2: { id: string };
let admin: APIRequestContext;
let companyCtx: APIRequestContext;
let mentee: APIRequestContext;
let mentorCtx: APIRequestContext;
let req3: { id: string };
let requestId = '';
let meetingId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }, info) => {
  const hash = await bcrypt.hash(PW, 10);
  org = await prisma.organization.create({ data: { name: `Loop Org ${stamp}`, slug: `loop-${stamp}` }, select: { id: true } });
  company = await prisma.company.create({ data: { name: `Loop Co ${stamp}`, orgId: org.id }, select: { id: true } });
  const user = (email: string, role: 'ADMIN' | 'COMPANY' | 'MENTOR' | 'MENTEE', companyId?: string, timezone?: string, preferredLanguage?: string) =>
    prisma.user.create({ data: { email, password: hash, role, fullName: email.split('@')[0], orgId: org.id, companyId, timezone, preferredLanguage, skills: [], ...(role === 'MENTOR' ? { mentorOnboardingSeenAt: new Date() } : {}) }, select: { id: true } });
  adminUser = await user(emails.admin, 'ADMIN');
  await user(emails.company, 'COMPANY', company.id, 'Europe/Berlin', 'de');
  mentorUser = await user(emails.mentor, 'MENTOR');
  menteeUser = await user(emails.mentee, 'MENTEE', undefined, 'Europe/Istanbul', 'tr');
  relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, companyId: company.id, mentorId: mentorUser.id, menteeId: menteeUser.id, status: 'ACTIVE', pipelineStatus: 'APPLICATION_100' }, select: { id: true } });
  req = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Backend ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  req2 = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Data ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  req3 = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Platform ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  for (const r of [req, req2, req3]) {
    await prisma.companyInterest.create({ data: { companyId: company.id, menteeId: menteeUser.id, requisitionId: r.id, status: 'SHORTLISTED', scopeKey: companyInterestScopeKey(company.id, menteeUser.id, r.id) } });
  }
  // The first role's shortlist as the deploy backfill leaves it — an application — so the company board (#1838) has a card to show the outcome on.
  await prisma.application.create({ data: { orgId: org.id, requisitionId: req.id, menteeId: menteeUser.id, companyId: company.id, stage: 'SHORTLISTED', status: 'ACTIVE', source: 'SHORTLIST' } });
  const baseURL = info.project.use.baseURL;
  [admin, companyCtx, mentee, mentorCtx] = await Promise.all([1, 2, 3, 4].map(() => playwright.request.newContext({ baseURL })));
  expect((await signInViaApi(admin, emails.admin, PW)).ok).toBe(true);
  expect((await signInViaApi(mentorCtx, emails.mentor, PW)).ok).toBe(true);
  expect((await signInViaApi(companyCtx, emails.company, PW)).ok).toBe(true);
  expect((await signInViaApi(mentee, emails.mentee, PW)).ok).toBe(true);
});

test.afterAll(async () => {
  await Promise.all([admin, companyCtx, mentee, mentorCtx].map((c) => c?.dispose()));
  await prisma.interviewPanel.deleteMany({ where: { subjectId: menteeUser?.id } }).catch(() => {});
  await prisma.statusChange.deleteMany({ where: { relationId: relation?.id } }).catch(() => {});
  const userIds = [adminUser, mentorUser, menteeUser].filter(Boolean).map((u) => u.id);
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } }).catch(() => {});
  await prisma.interviewRequest.deleteMany({ where: { menteeId: menteeUser?.id } }).catch(() => {});
  await prisma.meeting.deleteMany({ where: { relationId: relation?.id } }).catch(() => {});
  await prisma.application.deleteMany({ where: { menteeId: menteeUser?.id } }).catch(() => {});
  await prisma.companyInterest.deleteMany({ where: { menteeId: menteeUser?.id } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { id: relation?.id } }).catch(() => {});
  await prisma.requisition.deleteMany({ where: { orgId: org?.id ?? 'none' } }).catch(() => {});
  await prisma.user.deleteMany({ where: { OR: [{ email: { in: Object.values(emails) } }, { orgId: org?.id ?? 'none' }] } }).catch(() => {});
  await prisma.company.deleteMany({ where: { id: company?.id } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: org?.id } }).catch(() => {});
});

test('approve → schedule → the company sees the confirmed time; only the programme schedules, only proposed slots count', { tag: '@smoke' }, async ({ page }) => {
  const asked = await companyCtx.post('/api/interview-requests', { data: { requisitionId: req.id, menteeId: menteeUser.id, proposedSlots: [SLOT_A, SLOT_B] } });
  expect([200, 201]).toContain(asked.status());
  const row = await prisma.interviewRequest.findFirstOrThrow({ where: { requisitionId: req.id, menteeId: menteeUser.id }, select: { id: true } });
  requestId = row.id;
  const url = `/api/interview-requests/${requestId}/schedule`;
  const body = { slot: SLOT_A, timeZone: 'Europe/Berlin', guestEmails: [guestEmail] };
  // Not yet approved: refused server-side, whatever the UI shows.
  const early = await admin.post(url, { data: body });
  expect(early.status()).toBe(409);
  expect((await early.json()).code).toBe('not_approved');

  expect((await admin.patch(`/api/interview-requests/${requestId}`, { data: { action: 'approve' } })).status()).toBe(200);
  // A COMPANY never schedules; a MENTEE neither.
  expect((await companyCtx.post(url, { data: body })).status()).toBe(403);
  expect((await mentee.post(url, { data: body })).status()).toBe(403);
  // A time the company did not propose needs an explicit override.
  // A time that has passed is refused, override or not (#4186): nothing is created.
  const past = await admin.post(url, { data: { ...body, slot: '2026-01-12T10:00:00.000Z', override: true } });
  expect(past.status()).toBe(400);
  expect((await past.json()).code).toBe('slot_in_past');

  const notProposed = await admin.post(url, { data: { ...body, slot: '2036-03-12T10:00:00.000Z' } });
  expect(notProposed.status()).toBe(400);
  expect((await notProposed.json()).code).toBe('slot_not_proposed');
  expect((await admin.post(url, { data: { ...body, timeZone: 'Mars/Olympus' } })).status()).toBe(400);

  const meetingsBefore = await prisma.meeting.count({ where: { relationId: relation.id } });
  const scheduled = await admin.post(url, { data: body });
  expect(scheduled.status()).toBe(200);
  const result = await scheduled.json();
  expect(result.status).toBe('SCHEDULED');
  expect(result.scheduledAt).toBe(SLOT_A);
  meetingId = result.meetingId;

  const after = await prisma.interviewRequest.findUniqueOrThrow({ where: { id: requestId }, include: { meeting: { include: { guests: true } } } });
  expect(after.status).toBe('SCHEDULED');
  expect(after.meetingId).toBe(meetingId);
  expect(after.scheduledAt?.toISOString()).toBe(SLOT_A);
  expect(await prisma.meeting.count({ where: { relationId: relation.id } })).toBe(meetingsBefore + 1);
  expect(after.meeting).toMatchObject({ relationId: relation.id, timeZone: 'Europe/Berlin', status: 'SCHEDULED', createdById: adminUser.id });
  expect(after.meeting?.scheduledAt?.toISOString()).toBe(SLOT_A);
  expect(after.meeting?.title).toContain(`Loop Backend ${stamp}`);
  // The company's interviewer is a guest with no account and their own token.
  expect(after.meeting?.guests).toHaveLength(1);
  const guest = after.meeting!.guests[0];
  expect(guest.email).toBe(guestEmail);
  expect(await prisma.user.count({ where: { email: guestEmail } })).toBe(0);
  const rsvp = await mentee.post('/api/rsvp', { data: { token: guest.rsvpToken, response: 'yes' }, headers: freshIp('interview-loop guest rsvp') });
  expect(rsvp.status()).toBe(200);
  expect((await prisma.meetingGuest.findUniqueOrThrow({ where: { id: guest.id } })).rsvp).toBe('ACCEPTED');

  // Everyone hears the confirmed time, on their own clock: the mentee in
  // Istanbul (12:00, GMT+3), the company in Berlin (10:00, GMT+1).
  const menteeNote = await prisma.notification.findFirstOrThrow({ where: { userId: menteeUser.id, type: 'interview_request.scheduled' }, select: { params: true } });
  expect(JSON.stringify(menteeNote.params)).toContain('12:00');
  expect(JSON.stringify(menteeNote.params)).toContain('GMT+3');
  const companyUser = await prisma.user.findFirstOrThrow({ where: { email: emails.company }, select: { id: true } });
  const companyNote = await prisma.notification.findFirstOrThrow({ where: { userId: companyUser.id, type: 'interview_request.scheduled' }, select: { params: true } });
  expect(JSON.stringify(companyNote.params)).toContain('10:00');
  expect(JSON.stringify(companyNote.params)).toContain('GMT+1');
  expect(await prisma.notification.count({ where: { userId: mentorUser.id, type: 'interview_request.scheduled' } })).toBe(1);

  // Scheduling twice is refused: the status is no longer APPROVED.
  expect((await admin.post(url, { data: body })).status()).toBe(409);

  // The company screen shows the outcome, not an instruction.
  await signInAsFreshUser(page, emails.company, PW, '/company');
  await gotoSettled(page, `/company/requisitions/${req.id}`);
  const shown = page.locator('[data-testid="interview-scheduled-at"]:visible');
  await expect(shown).toBeVisible();
  await expect(shown).toContainText('2036');
  await expect(shown).toContainText('GMT');
  await expect(page.getByText('Coordinate the interview with the program team.')).toHaveCount(0);
});

test('two concurrent schedules produce one meeting and one 409', async () => {
  const asked = await companyCtx.post('/api/interview-requests', { data: { requisitionId: req2.id, menteeId: menteeUser.id, proposedSlots: [SLOT_B] } });
  expect([200, 201]).toContain(asked.status());
  const row = await prisma.interviewRequest.findFirstOrThrow({ where: { requisitionId: req2.id, menteeId: menteeUser.id }, select: { id: true } });
  expect((await admin.patch(`/api/interview-requests/${row.id}`, { data: { action: 'approve' } })).status()).toBe(200);
  const before = await prisma.meeting.count({ where: { relationId: relation.id } });
  const url = `/api/interview-requests/${row.id}/schedule`;
  const body = { slot: SLOT_B, timeZone: 'Europe/Istanbul' };
  const [a, b] = await Promise.all([admin.post(url, { data: body }), admin.post(url, { data: body })]);
  expect([a.status(), b.status()].sort()).toEqual([200, 409]);
  // The loser's meeting rolled back with its transaction: exactly one row.
  expect(await prisma.meeting.count({ where: { relationId: relation.id } })).toBe(before + 1);
  const after = await prisma.interviewRequest.findUniqueOrThrow({ where: { id: row.id } });
  expect(after.status).toBe('SCHEDULED');
  expect(after.meetingId).not.toBeNull();
});

test('the panel convened with the meeting scores it; a closed panel\'s outcome moves the application and tells the company the decision only', async () => {
  // The application the panel will decide on: shortlisted, moved to INTERVIEW by the approval (#1836).
  const application = await prisma.application.create({
    data: { orgId: org.id, requisitionId: req3.id, menteeId: menteeUser.id, companyId: company.id, stage: 'SHORTLISTED', status: 'ACTIVE', source: 'SHORTLIST' },
    select: { id: true },
  });
  const asked = await companyCtx.post('/api/interview-requests', { data: { requisitionId: req3.id, menteeId: menteeUser.id, proposedSlots: [SLOT_A] } });
  expect([200, 201]).toContain(asked.status());
  const row = await prisma.interviewRequest.findFirstOrThrow({ where: { requisitionId: req3.id, menteeId: menteeUser.id }, select: { id: true } });
  expect((await admin.patch(`/api/interview-requests/${row.id}`, { data: { action: 'approve' } })).status()).toBe(200);
  expect((await prisma.application.findUniqueOrThrow({ where: { id: application.id } })).stage).toBe('INTERVIEW');

  // Scheduling with createPanel convenes the panel in the same transaction: its scheduledAt is the meeting's.
  const scheduled = await admin.post(`/api/interview-requests/${row.id}/schedule`, {
    data: { slot: SLOT_A, timeZone: 'Europe/Berlin', createPanel: true, interviewerIds: [mentorUser.id, adminUser.id] },
  });
  expect(scheduled.status()).toBe(200);
  const { meetingId: panelMeetingId, panelId } = await scheduled.json();
  expect(panelId).toBeTruthy();
  const panel = await prisma.interviewPanel.findUniqueOrThrow({ where: { id: panelId }, include: { members: true } });
  expect(panel.meetingId).toBe(panelMeetingId);
  expect(panel.scheduledAt?.toISOString()).toBe(SLOT_A);
  expect(panel.subjectId).toBe(menteeUser.id);
  expect(panel.members.map((m) => m.userId).sort()).toEqual([adminUser.id, mentorUser.id].sort());
  expect((await prisma.interviewRequest.findUniqueOrThrow({ where: { id: row.id } })).panelId).toBe(panelId);
  // Both interviewers were assigned the panel.
  expect(await prisma.notification.count({ where: { userId: mentorUser.id, type: { in: ['interview.assigned', 'interview.assignedBlind'] } } })).toBeGreaterThanOrEqual(1);

  const url = `/api/interview-panels/${panelId}/outcome`;
  const offer = { decision: 'OFFER', applicationId: application.id };
  // No outcome pre-empts the scorecards.
  const early = await admin.post(url, { data: offer });
  expect(early.status()).toBe(409);
  expect((await early.json()).code).toBe('panel_open');
  expect((await admin.post(`/api/interview-panels/${panelId}/close`)).status()).toBe(200);
  // Neither the candidate nor the company decides.
  expect((await mentee.post(url, { data: offer })).status()).toBe(403);
  expect((await companyCtx.post(url, { data: offer })).status()).toBe(403);
  // A rejection needs a reason code.
  const noReason = await admin.post(url, { data: { decision: 'REJECT', applicationId: application.id } });
  expect(noReason.status()).toBe(400);
  expect((await noReason.json()).code).toBe('disposition_required');
  // The panel view hands the decider the candidate's open applications.
  const view = await (await admin.get(`/api/interview-panels/${panelId}`)).json();
  expect(view.panel.canDecide).toBe(true);
  expect(view.applications.map((a: { id: string }) => a.id)).toContain(application.id);

  const companyUser = await prisma.user.findFirstOrThrow({ where: { email: emails.company }, select: { id: true } });
  const beforePipeline = (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).pipelineStatus;
  const recorded = await admin.post(url, { data: offer });
  expect(recorded.status()).toBe(200);
  const body = await recorded.json();
  expect(body.application).toMatchObject({ id: application.id, fromStage: 'INTERVIEW', stage: 'OFFER' });
  expect(body.pipeline).toBeNull();
  const app = await prisma.application.findUniqueOrThrow({ where: { id: application.id }, include: { events: true } });
  expect(app.stage).toBe('OFFER');
  expect(app.events.map((e) => e.toStage)).toEqual(['INTERVIEW', 'OFFER']);
  const sealed = await prisma.interviewPanel.findUniqueOrThrow({ where: { id: panelId } });
  expect(sealed).toMatchObject({ outcome: 'OFFER', outcomeById: adminUser.id, outcomeApplicationId: application.id });
  expect(sealed.outcomeAt).not.toBeNull();
  // The company hears the decision — and nothing from the scorecards.
  const told = await prisma.notification.findMany({ where: { userId: companyUser.id, type: { startsWith: 'interview_panel.outcome' } } });
  expect(told).toHaveLength(1);
  expect(told[0].type).toBe('interview_panel.outcome.offer');
  expect(await prisma.notificationDelivery.count({ where: { userId: companyUser.id, eventKey: 'interview_panel.outcome.offer', channel: 'email' } })).toBe(1);
  expect(JSON.stringify(told[0].params)).not.toMatch(/score|divergence|spread/i);
  // Not asked for: the pipeline stage stays.
  expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).pipelineStatus).toBe(beforePipeline);
  // Sealed once.
  const again = await admin.post(url, { data: offer });
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe('outcome_recorded');
  expect((await (await admin.get(`/api/interview-panels/${panelId}`)).json()).panel.outcome).toBe('OFFER');
});

test('the active mentor may record the outcome, and the pipeline stage moves only on the explicit flag', async () => {
  const application = await prisma.application.create({
    data: { orgId: org.id, requisitionId: req2.id, menteeId: menteeUser.id, companyId: company.id, stage: 'INTERVIEW', status: 'ACTIVE', source: 'SHORTLIST' },
    select: { id: true },
  });
  const panel = await prisma.interviewPanel.create({
    data: { orgId: org.id, subjectId: menteeUser.id, title: 'Second round', closedAt: new Date(), createdById: adminUser.id, members: { create: [{ userId: adminUser.id }] } },
    select: { id: true },
  });
  const before = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id }, select: { pipelineStatus: true } });
  const statusChangesBefore = await prisma.statusChange.count({ where: { relationId: relation.id } });
  const advanced = await mentorCtx.post(`/api/interview-panels/${panel.id}/outcome`, { data: { decision: 'ADVANCE', applicationId: application.id, advancePipeline: true, note: 'strong round' } });
  expect(advanced.status()).toBe(200);
  const body = await advanced.json();
  expect(body.application.stage).toBe('OFFER');
  expect(body.pipeline).toMatchObject({ moved: true, from: before.pipelineStatus });
  expect(body.pipeline.to).not.toBe(before.pipelineStatus);
  const after = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id }, select: { pipelineStatus: true } });
  expect(after.pipelineStatus).toBe(body.pipeline.to);
  // The shared stage write path recorded the move.
  expect(await prisma.statusChange.count({ where: { relationId: relation.id } })).toBe(statusChangesBefore + 1);
  expect((await prisma.interviewPanel.findUniqueOrThrow({ where: { id: panel.id } })).outcome).toBe('ADVANCE');
});

test('a panel everyone has scored waits for a decision, and takes it without being closed by hand', async ({ page }) => {
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Final ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  const application = await prisma.application.create({
    data: { orgId: org.id, requisitionId: role.id, menteeId: menteeUser.id, companyId: company.id, stage: 'INTERVIEW', status: 'ACTIVE', source: 'SHORTLIST' },
    select: { id: true },
  });
  const panel = await prisma.interviewPanel.create({
    data: { orgId: org.id, subjectId: menteeUser.id, title: 'Final round', createdById: adminUser.id, members: { create: [{ userId: adminUser.id }, { userId: mentorUser.id }] } },
    select: { id: true },
  });
  const listed = async (status: string) => (await (await admin.get(`/api/interview-panels?status=${status}`)).json()) as { counts: Record<string, number>; panels: { id: string; toDecide: boolean }[] };
  const queued = async () => ((await (await admin.get('/api/admin/hiring/queues')).json()).queues.panelsToDecide.items as { id: string; candidate: string }[]).filter((p) => p.id === panel.id);
  const score = (authorId: string) => prisma.evaluation.create({ data: { type: 'INTERVIEW', panelId: panel.id, subjectId: menteeUser.id, authorId, scores: {}, submittedAt: new Date() } });

  await score(mentorUser.id);
  // One scorecard is missing: it waits for the admin's score, not for a decision.
  expect((await listed('TO_SCORE')).panels.map((p) => p.id)).toContain(panel.id);
  expect((await listed('TO_DECIDE')).panels.map((p) => p.id)).not.toContain(panel.id);
  expect(await queued()).toEqual([]);
  const early = await admin.post(`/api/interview-panels/${panel.id}/outcome`, { data: { decision: 'OFFER', applicationId: application.id } });
  expect((await early.json()).code).toBe('panel_open');

  await score(adminUser.id);
  expect((await listed('TO_SCORE')).panels.map((p) => p.id)).not.toContain(panel.id);
  const waiting = await listed('TO_DECIDE');
  expect(waiting.panels).toEqual([expect.objectContaining({ id: panel.id, toDecide: true })]);
  expect(waiting.counts.TO_DECIDE).toBe(1);
  expect(await queued()).toHaveLength(1);
  // Who only interviews is not told what the organization owes.
  expect((await (await mentorCtx.get('/api/interview-panels')).json()).counts.TO_DECIDE).toBeUndefined();

  // The desk leads to the panel, and the panel takes the decision as it is.
  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/interviews?status=TO_DECIDE');
  await expect(page.getByTestId('panel-status-to_decide')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId(`panel-${panel.id}`).getByRole('link').click();
  await expect(page.getByTestId('panel-close')).toHaveCount(0);
  await page.getByTestId('panel-outcome-offer').check();
  await page.getByTestId('panel-outcome-application').selectOption(application.id);
  await page.getByTestId('panel-outcome-record').click();
  await expect(page.getByTestId('panel-outcome-recorded')).toBeVisible();
  const sealed = await prisma.interviewPanel.findUniqueOrThrow({ where: { id: panel.id } });
  expect(sealed.outcome).toBe('OFFER');
  expect(sealed.closedAt).not.toBeNull();
  expect(await queued()).toEqual([]);
});

test('the queue schedules an interview with its length, its room and the people who score it', async ({ page }) => {
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Scored ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  const request = await prisma.interviewRequest.create({
    data: { orgId: org.id, companyId: company.id, requisitionId: role.id, menteeId: menteeUser.id, status: 'APPROVED', proposedSlots: [SLOT_B] },
    select: { id: true },
  });
  // A second one waits too: the forms stay closed until one is asked for.
  const otherRole = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Loop Other ${stamp}`, openings: 1, requiredSkills: [] }, select: { id: true } });
  const waiting = await prisma.interviewRequest.create({
    data: { orgId: org.id, companyId: company.id, requisitionId: otherRole.id, menteeId: menteeUser.id, status: 'APPROVED', proposedSlots: [SLOT_B] },
    select: { id: true },
  });
  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/interview-requests?status=APPROVED');
  const card = page.getByTestId(`interview-request-${request.id}`);
  await expect(page.getByTestId(`interview-request-${waiting.id}`)).toBeVisible();
  await expect(page.getByTestId('interview-schedule-form')).toHaveCount(0);
  await card.getByTestId('interview-schedule-open').click();
  await card.getByTestId('meeting-duration-select').selectOption('60');
  await card.getByTestId('interview-meet-link').fill('http://not-secure.example/room');
  await card.getByTestId('interview-scored').check();
  await card.getByTestId('interview-schedule').click();
  // Asked for a score, and nobody named to give one.
  await expect(card.getByRole('alert')).toContainText('Choose who scores');
  await card.getByTestId(`interview-scorers-${mentorUser.id}`).check();
  await card.getByTestId('interview-schedule').click();
  // The refusal says it is the link.
  await expect(card.getByTestId('meet-link-refusal')).toBeVisible();
  await card.getByTestId('interview-meet-link').fill('https://meet.google.com/abc-defg-hij');
  // A mistyped interviewer is pointed out; nothing is sent without them.
  const address = card.getByTestId(`interview-guests-${request.id}-email-input`);
  await address.fill(`first-${stamp}@guest.example, second-${stamp}@guest`);
  await card.getByTestId('interview-schedule').click();
  await expect(card.getByTestId(`interview-guests-${request.id}-email-error`)).toBeVisible();
  await expect(address).toHaveValue(`second-${stamp}@guest`);
  expect((await prisma.interviewRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe('APPROVED');
  await address.fill(`second-${stamp}@guest.example`);
  await card.getByTestId('interview-schedule').click();
  await expect.poll(async () => (await prisma.interviewRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe('SCHEDULED');
  const row = await prisma.interviewRequest.findUniqueOrThrow({ where: { id: request.id }, include: { meeting: { include: { guests: true } }, panel: { include: { members: true } } } });
  expect(row.meeting?.guests.map((g) => g.email).sort()).toEqual([`first-${stamp}@guest.example`, `second-${stamp}@guest.example`]);
  expect(row.meeting).toMatchObject({ durationMinutes: 60, meetLink: 'https://meet.google.com/abc-defg-hij' });
  expect(row.panel?.members.map((m) => m.userId)).toEqual([mentorUser.id]);

  await gotoSettled(page, '/admin/interview-requests?status=SCHEDULED');
  await card.getByTestId('interview-open-panel').click();
  await expect(page).toHaveURL(new RegExp(`/interviews/${row.panelId}`));
});

test('a panel is made from the form behind its button', async ({ page }) => {
  const observer = await prisma.user.create({ data: { email: uniqueEmail('loop-observer'), password: 'x', fullName: 'Loop Observer', role: 'ADMIN', adminLevel: 'OBSERVER', orgId: org.id }, select: { id: true } });
  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/interviews');
  await expect(page.getByTestId('panel-form')).toHaveCount(0);
  await page.getByTestId('panel-open').click();
  // A read-only administrator can never fill in a scorecard, and a mentor is not offered their mentees.
  await expect(page.getByTestId(`panel-interviewers-${adminUser.id}`)).toBeVisible();
  await expect(page.getByTestId(`panel-interviewers-${observer.id}`)).toHaveCount(0);
  const offered = (await (await mentorCtx.get('/api/users?view=picker&for=interview')).json()).users.map((p: { id: string }) => p.id);
  expect(offered).toContain(adminUser.id);
  expect(offered).not.toContain(observer.id);
  expect(offered).not.toContain(menteeUser.id);
  const ghost = await admin.post('/api/interview-panels', { data: { subjectId: menteeUser.id, interviewerIds: [observer.id] } });
  expect((await ghost.json()).code).toBe('no_valid_interviewers');
  await page.getByTestId('panel-subject').selectOption(menteeUser.id);
  await page.getByTestId(`panel-interviewers-${mentorUser.id}`).check();
  await page.getByTestId('panel-create').click();
  await expect(page.getByTestId('panel-form')).toHaveCount(0);
  const made = await prisma.interviewPanel.findFirstOrThrow({ where: { orgId: org.id }, orderBy: { createdAt: 'desc' }, include: { members: true } });
  expect(made.members.map((m) => m.userId)).toEqual([mentorUser.id]);
  await expect(page.getByTestId(`panel-${made.id}`)).toBeVisible();
});

const mailed = async (userId: string, eventKey: string) => prisma.notificationDelivery.count({ where: { userId, eventKey, channel: 'email' } });

test('an interview moved and then called off from the calendar takes its request and panel along, and the company and the interviewer hear of both', async () => {
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: 'Moved Role', status: 'OPEN', openings: 1, requiredSkills: [] }, select: { id: true } });
  const asked = await prisma.interviewRequest.create({ data: { orgId: org.id, companyId: company.id, requisitionId: role.id, menteeId: menteeUser.id, status: 'APPROVED' }, select: { id: true } });
  const scheduled = await admin.post(`/api/interview-requests/${asked.id}/schedule`, { data: { slot: SLOT_B, override: true, timeZone: 'Europe/Berlin', createPanel: true, interviewerIds: [mentorUser.id] } });
  expect(scheduled.status(), await scheduled.text()).toBe(200);
  const { meetingId: meeting, panelId } = await scheduled.json();
  const companyUser = await prisma.user.findFirstOrThrow({ where: { email: emails.company }, select: { id: true } });
  const reads = (userId: string, type: string) => prisma.notification.findMany({ where: { userId, type }, select: { link: true } });
  expect(await reads(mentorUser.id, 'interview.assigned')).toContainEqual({ link: `/interviews/${panelId}` });
  expect(await mailed(mentorUser.id, 'interview.assigned')).toBeGreaterThan(0);

  const later = new Date(new Date(SLOT_B).getTime() + 26 * 3_600_000).toISOString();
  expect((await admin.patch(`/api/meetings/${meeting}`, { data: { scheduledAt: later, timeZone: 'Europe/Berlin', force: true } })).status()).toBe(200);
  const moved = await prisma.interviewRequest.findUniqueOrThrow({ where: { id: asked.id }, include: { panel: true } });
  expect(moved.scheduledAt?.toISOString()).toBe(later);
  expect(moved.panel?.scheduledAt?.toISOString()).toBe(later);
  expect(await reads(companyUser.id, 'interview_request.moved')).toEqual([{ link: `/company/requisitions/${role.id}` }]);
  expect(await reads(mentorUser.id, 'interview.moved')).toEqual([{ link: `/interviews/${panelId}` }]);

  const before = (await reads(companyUser.id, 'interview_request.cancelled')).length;
  expect((await admin.patch(`/api/meetings/${meeting}`, { data: { status: 'CANCELLED', cancelReason: 'Position on hold' } })).status()).toBe(200);
  expect(await prisma.interviewRequest.findUniqueOrThrow({ where: { id: asked.id } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'Position on hold' });
  expect(await reads(companyUser.id, 'interview_request.cancelled')).toHaveLength(before + 1);
  expect(await reads(mentorUser.id, 'interview.calledOff')).toEqual([{ link: `/interviews/${panelId}` }]);
  // Nobody owes a score for an interview that will not take place.
  const panel = (await (await admin.get(`/api/interview-panels/${panelId}`)).json()).panel;
  expect(panel).toMatchObject({ calledOff: true, canRemind: false });
  expect((await admin.post(`/api/interview-panels/${panelId}/remind`)).status()).toBe(404);
});

test('a cancellation writes CANCELLED and takes the meeting off the calendars without deleting it', async () => {
  const url = `/api/interview-requests/${requestId}/cancel`;
  // The mentee is not an actor here.
  expect((await mentee.post(url, { data: {} })).status()).toBe(403);
  // The company may cancel its own request.
  const cancelled = await companyCtx.post(url, { data: { reason: 'Role filled internally' } });
  expect(cancelled.status()).toBe(200);
  const after = await prisma.interviewRequest.findUniqueOrThrow({ where: { id: requestId }, include: { meeting: true } });
  expect(after.status).toBe('CANCELLED');
  expect(after.cancelReason).toBe('Role filled internally');
  expect(after.cancelledAt).not.toBeNull();
  expect(after.meeting).not.toBeNull();
  expect(after.meeting?.status).toBe('CANCELLED');
  expect(after.meeting?.cancelReason).toBe('Role filled internally');
  // Off the calendar: the meetings list no longer shows it as on.
  const list = await admin.get('/api/meetings');
  expect(list.status()).toBe(200);
  const mine = (await list.json()).meetings.find((m: { id: string }) => m.id === meetingId);
  expect(mine?.status).toBe('CANCELLED');
  // The mentee and the mentor are told; the company cancelled, so it is not.
  expect(await prisma.notification.count({ where: { userId: menteeUser.id, type: 'interview_request.cancelled' } })).toBe(1);
  expect(await prisma.notification.count({ where: { userId: mentorUser.id, type: 'interview_request.cancelled' } })).toBe(1);
  // Whoever was invited by mail is told by mail that it is off: the mentee and the company's guest.
  expect(await mailed(menteeUser.id, 'meeting.cancelled')).toBe(1);
  expect(await prisma.emailLog.count({ where: { to: guestEmail, subject: { startsWith: 'Cancelled' } } })).toBe(1);
  // Terminal: a second cancellation and a late schedule are both refused.
  expect((await companyCtx.post(url, { data: {} })).status()).toBe(409);
  expect((await admin.post(`/api/interview-requests/${requestId}/schedule`, { data: { slot: SLOT_A, timeZone: 'Europe/Berlin' } })).status()).toBe(409);
});

test('a rejected or withdrawn application calls off the interview still ahead, never one that took place', async () => {
  for (const by of ['company side', 'applicant'] as const) {
    const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Closed ${by}`, status: 'OPEN', openings: 1, requiredSkills: [] }, select: { id: true } });
    const pair = { orgId: org.id, companyId: company.id, requisitionId: role.id, menteeId: menteeUser.id };
    const application = await prisma.application.create({ data: { ...pair, stage: 'INTERVIEW', status: 'ACTIVE', source: 'SHORTLIST' }, select: { id: true } });
    const held = await prisma.interviewRequest.create({ data: { ...pair, status: 'SCHEDULED', scheduledAt: new Date(Date.now() - 86_400_000) }, select: { id: true } });
    const ahead = await prisma.interviewRequest.create({ data: { ...pair, status: 'APPROVED' }, select: { id: true } });
    const scheduled = await admin.post(`/api/interview-requests/${ahead.id}/schedule`, { data: { slot: SLOT_B, override: true, timeZone: 'Europe/Berlin' } });
    expect(scheduled.status(), await scheduled.text()).toBe(200);
    const mentorTold = () => prisma.notification.count({ where: { userId: mentorUser.id, type: 'interview_request.cancelled' } });
    const before = await mentorTold();
    const offer = await prisma.offer.create({
      data: { orgId: org.id, relationId: relation.id, companyId: company.id, requisitionId: role.id, position: `Closed ${by}`, status: 'SENT', sentAt: new Date(), createdById: adminUser.id },
      select: { id: true },
    });
    const closed = by === 'applicant'
      ? await mentee.patch(`/api/applications/${application.id}`, { data: { action: 'withdraw' } })
      : await admin.patch(`/api/applications/${application.id}/stage`, { data: { expectedStage: 'INTERVIEW', toStage: 'REJECTED', dispositionCode: 'SKILLS' } });
    expect(closed.status(), await closed.text()).toBe(200);
    await expect.poll(async () => (await prisma.interviewRequest.findUniqueOrThrow({ where: { id: ahead.id } })).status, { timeout: 30_000 }).toBe('CANCELLED');
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: (await scheduled.json()).meetingId } })).status).toBe('CANCELLED');
    expect((await prisma.interviewRequest.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('SCHEDULED');
    // The mentor hears of it either way.
    await expect.poll(mentorTold, { timeout: 15_000 }).toBe(before + 1);
    // The unanswered offer goes too, and the other side is told.
    await expect.poll(async () => (await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).status, { timeout: 15_000 }).toBe('WITHDRAWN');
    const [told, type] = by === 'applicant' ? [adminUser.id, 'offer_withdrawn.admin'] : [menteeUser.id, 'offer_withdrawn.mentee'];
    await expect.poll(() => prisma.notification.count({ where: { userId: told, type } }), { timeout: 15_000 }).toBe(1);
  }
});
