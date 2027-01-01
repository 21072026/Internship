import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, seedMenteeWithRelation, cleanupMenteeWithRelation, type SeededRelation } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';

/**
 * A pairing's lifecycle — pause, resume, end with a reason, reopen (#1770).
 *
 * POST /api/mentorship/[id]/lifecycle is the ONE writer of the state, and who
 * may make which move is a server rule (checkLifecycleMove), so the authorization
 * matrix is pinned through the API: a mentee never moves their own pairing, a
 * mentor moves only their own (someone else's reads as 404), an end needs a
 * reason, an illegal move is 409, and PUT no longer takes `status` at all.
 * The second test drives the admin and mentor screens end to end.
 */

const PASSWORD = 'Lifecycle123!';

async function signedIn(email: string): Promise<APIRequestContext> {
  const ctx = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
  const res = await signInViaApi(ctx, email, PASSWORD, { headers: freshIp('relation-lifecycle') });
  expect(res.ok, `sign-in as ${email}`).toBe(true);
  return ctx;
}

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('lifecycle moves are authorized and validated by the server', { tag: '@smoke' }, async () => {
  const seeded = await seedMenteeWithRelation('lcauthz', PASSWORD);
  const otherMentorEmail = uniqueEmail('lcauthz-other');
  await seedUser(otherMentorEmail, PASSWORD, 'MENTOR', 'Other Mentor');
  const contexts: APIRequestContext[] = [];
  try {
    const mentee = await signedIn(seeded.menteeEmail);
    const otherMentor = await signedIn(otherMentorEmail);
    const mentor = await signedIn(seeded.mentorEmail);
    contexts.push(mentee, otherMentor, mentor);
    const url = `/api/mentorship/${seeded.relationId}/lifecycle`;

    // The mentee: never, not even a pause of their own pairing (their path is the re-match request).
    expect((await mentee.post(url, { data: { to: 'PAUSED' } })).status()).toBe(403);
    expect((await mentee.get(url)).status()).toBe(403);
    // A mentor who is not this pair's: the pairing does not exist for them.
    expect((await otherMentor.post(url, { data: { to: 'PAUSED' } })).status()).toBe(404);
    expect((await otherMentor.get(url)).status()).toBe(404);

    // PUT cannot write the state any more — it says where to go instead.
    const put = await mentor.put(`/api/mentorship/${seeded.relationId}`, { data: { status: 'COMPLETED' } });
    expect(put.status()).toBe(400);
    expect((await put.json()).code).toBe('use_lifecycle_endpoint');

    // The own mentor pauses; `status` is derived, not taken from the body.
    const pause = await mentor.post(url, { data: { to: 'PAUSED', status: 'COMPLETED' } });
    expect(pause.status()).toBe(200);
    let row = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: seeded.relationId } });
    expect(row.lifecycleState).toBe('PAUSED');
    expect(row.status).toBe('ACTIVE');
    expect(row.pausedAt).not.toBeNull();

    // An end needs a reason, and the reason decides the state.
    const noReason = await mentor.post(url, { data: { to: 'ENDED_EARLY' } });
    expect(noReason.status()).toBe(400);
    expect((await noReason.json()).code).toBe('reason_required');
    const mismatch = await mentor.post(url, { data: { to: 'COMPLETED', reasonCode: 'no_fit' } });
    expect(mismatch.status()).toBe(400);
    expect((await mismatch.json()).code).toBe('reason_mismatch');
    // The flows that also create a successor keep their own doors.
    expect((await mentor.post(url, { data: { to: 'ENDED_REMATCHED', reasonCode: 'no_fit' } })).status()).toBe(400);

    const end = await mentor.post(url, { data: { to: 'ENDED_EARLY', reasonCode: 'mentor_unavailable', reasonNote: 'Moving abroad' } });
    expect(end.status()).toBe(200);
    row = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: seeded.relationId } });
    expect(row.lifecycleState).toBe('ENDED_EARLY');
    expect(row.status).toBe('COMPLETED');
    expect(row.endReasonCode).toBe('mentor_unavailable');
    expect(row.completedAt).not.toBeNull();
    expect(row.pausedAt).toBeNull();

    // An ended pairing cannot be paused, and a mentor cannot reopen it.
    // The bus (#1998): exactly the two committed moves, the end's code and
    // never its note; the refused calls raised nothing.
    const raised = await prisma.domainEvent.findMany({
      where: { name: 'mentorship.lifecycle_changed', subjectId: seeded.relationId },
      orderBy: { createdAt: 'asc' },
    });
    expect(raised.map((e) => e.payload)).toEqual([
      { relationId: seeded.relationId, from: 'ACTIVE', to: 'PAUSED', reasonCode: null },
      { relationId: seeded.relationId, from: 'PAUSED', to: 'ENDED_EARLY', reasonCode: 'mentor_unavailable' },
    ]);
    const illegal = await mentor.post(url, { data: { to: 'PAUSED' } });
    expect(illegal.status()).toBe(409);
    expect(await illegal.json()).toMatchObject({ code: 'illegal_transition', from: 'ENDED_EARLY', to: 'PAUSED' });
    expect((await mentor.post(url, { data: { to: 'ACTIVE' } })).status()).toBe(403);

    // One audit row per move, newest first, with the actor and the reason.
    const history = await (await mentor.get(url)).json();
    expect(history.state).toBe('ENDED_EARLY');
    expect(history.events.map((e: { toState: string }) => e.toState)).toEqual(['ENDED_EARLY', 'PAUSED']);
    expect(history.events[0]).toMatchObject({ reasonCode: 'mentor_unavailable', reasonNote: 'Moving abroad', fromState: 'PAUSED' });

    // Both sides were told — the mentee by an in-app notification, never the reason.
    const notes = await prisma.notification.findMany({ where: { userId: seeded.menteeId, type: { startsWith: 'relation.lifecycle_' } } });
    expect(notes.map((n) => n.type).sort()).toEqual(['relation.lifecycle_ended', 'relation.lifecycle_paused']);
    expect(JSON.stringify(notes.map((n) => n.params))).not.toContain('Moving abroad');
  } finally {
    for (const ctx of contexts) await ctx.dispose();
    await cleanupMenteeWithRelation(seeded);
    await cleanupByEmail(otherMentorEmail);
  }
});

test('admin pauses and resumes on /admin/mentorship; the mentor ends with a reason and sees the history', async ({ page }) => {
  const seeded: SeededRelation = await seedMenteeWithRelation('lcui', PASSWORD);
  const adminEmail = uniqueEmail('lcui-admin');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Lifecycle Admin');
  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await gotoSettled(page, '/admin/mentorship');
    const row = page.getByTestId(`mentorship-row-${seeded.relationId}`);
    const menu = row.getByTestId(`mentorship-actions-${seeded.relationId}`);
    await menu.click();
    await row.getByTestId('lifecycle-pause').click();
    const dialog = page.getByTestId('lifecycle-dialog');
    await dialog.getByTestId('lifecycle-submit').click();
    await expect(dialog).toBeHidden();
    await expect(row.getByTestId('relation-lifecycle-badge')).toHaveAttribute('data-state', 'PAUSED');
    await menu.click();
    await expect(row.getByTestId('lifecycle-resume')).toBeVisible();
    await page.keyboard.press('Escape');

    // A paused pair keeps its portal (free core: pause is never a feature gate).
    const mentee = await signedIn(seeded.menteeEmail);
    expect((await mentee.get('/portal')).status()).toBe(200);
    await mentee.dispose();

    await menu.click();
    await row.getByTestId('lifecycle-resume').click();
    await expect(row.getByTestId('relation-lifecycle-badge')).toHaveCount(0);
    await menu.click();
    await expect(row.getByTestId('lifecycle-pause')).toBeVisible();

    // The mentor ends their own pairing — the dialog cannot submit without a reason.
    await page.context().clearCookies();
    await signInAndSettle(page, seeded.mentorEmail, PASSWORD, '/mentor');
    await gotoSettled(page, `/mentor/mentees/${seeded.relationId}`);
    const card = page.getByTestId('mentee-lifecycle-card');
    await card.getByTestId('lifecycle-end').click();
    await expect(dialog.getByTestId('lifecycle-submit')).toBeDisabled();
    await dialog.getByTestId('lifecycle-reason').selectOption('schedule_conflict');
    await dialog.getByTestId('lifecycle-note').fill('Exam season clash');
    await dialog.getByTestId('lifecycle-submit').click();
    await expect(dialog).toBeHidden();

    const rows = card.getByTestId('lifecycle-history-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('Exam season clash');
    await expect(card.getByTestId('lifecycle-end')).toHaveCount(0);
  } finally {
    await cleanupMenteeWithRelation(seeded);
    await cleanupByEmail(adminEmail);
  }
});

test('ending a pair, or changing its mentor, calls off the meetings still ahead when asked, never an interview', async ({ page }) => {
  const ended = await seedMenteeWithRelation('lcmeet', PASSWORD);
  const moved = await seedMenteeWithRelation('lcmove', PASSWORD);
  const asked = await seedMenteeWithRelation('lcask', PASSWORD);
  const adminEmail = uniqueEmail('lcmeet-admin');
  const newMentorEmail = uniqueEmail('lcmeet-new');
  const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Meetings Admin');
  const newMentor = await seedUser(newMentorEmail, PASSWORD, 'MENTOR', 'Next Mentor');
  const DAY = 86_400_000;
  const meeting = async (pair: SeededRelation, title: string, days: number) =>
    (await prisma.meeting.create({ data: { relationId: pair.relationId, title, scheduledAt: new Date(Date.now() + days * DAY), rsvpToken: `${title}-${pair.relationId}`, createdById: pair.mentorId }, select: { id: true } })).id;
  const stateOf = async (pair: SeededRelation) =>
    Object.fromEntries((await prisma.meeting.findMany({ where: { relationId: pair.relationId }, select: { title: true, status: true } })).map((m) => [m.title, m.status]));
  const requestIds: string[] = [];
  try {
    // The seed's own meeting would count too.
    await prisma.meeting.deleteMany({ where: { relationId: { in: [ended.relationId, moved.relationId, asked.relationId] } } });
    await meeting(ended, 'held', -3);
    await meeting(ended, 'next', 2);
    await meeting(ended, 'later', 9);
    const interview = await meeting(ended, 'interview', 4);
    await prisma.interviewPanel.create({ data: { subjectId: ended.menteeId, title: 'Interview', meetingId: interview } });
    await meeting(moved, 'next', 2);
    await meeting(asked, 'next', 2);

    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await gotoSettled(page, '/admin/mentorship');
    const row = page.getByTestId(`mentorship-row-${ended.relationId}`);
    await row.getByTestId(`mentorship-actions-${ended.relationId}`).click();
    await row.getByTestId('lifecycle-end').click();
    const dialog = page.getByTestId('lifecycle-dialog');
    await expect(dialog.getByTestId('cancel-meetings')).toBeChecked();
    await expect(dialog).toContainText('Call off their meetings still to come: 2');
    await dialog.getByTestId('lifecycle-reason').selectOption('schedule_conflict');
    await dialog.getByTestId('lifecycle-submit').click();
    await expect(dialog).toBeHidden();
    expect(await stateOf(ended)).toEqual({ held: 'SCHEDULED', next: 'CANCELLED', later: 'CANCELLED', interview: 'SCHEDULED' });
    // Both sides hear of each meeting.
    expect(await prisma.notification.count({ where: { userId: { in: [ended.menteeId, ended.mentorId] }, type: 'meeting.cancelled' } })).toBe(4);

    const transfer = (data: object) => page.request.post(`/api/mentorship/${moved.relationId}/transfer`, { data });
    expect((await transfer({ toMentorId: newMentor.id, reasonCode: 'no_fit', cancelMeetings: true })).status()).toBe(200);
    expect(await stateOf(moved)).toEqual({ next: 'CANCELLED' });

    const request = await prisma.mentorshipRequest.create({ data: { menteeId: asked.menteeId, status: 'PENDING', replacesRelationId: asked.relationId, rematchReason: 'no_fit' }, select: { id: true } });
    requestIds.push(request.id);
    await gotoSettled(page, '/admin/mentorship');
    await expect(page.getByTestId(`rematch-detail-${request.id}`).getByTestId('cancel-meetings')).toBeChecked();
    await page.getByTestId(`rematch-detail-${request.id}`).getByTestId('cancel-meetings').uncheck();
    // Not asked: the meeting stays, as it did before.
    const approve = await page.request.put('/api/admin/mentorship-requests', { data: { requestId: request.id, action: 'approve', mentorId: newMentor.id } });
    expect(approve.status()).toBe(200);
    expect(await stateOf(asked)).toEqual({ next: 'SCHEDULED' });
  } finally {
    await prisma.interviewPanel.deleteMany({ where: { subjectId: ended.menteeId } });
    await prisma.mentorshipRequest.deleteMany({ where: { id: { in: requestIds } } });
    await prisma.meeting.deleteMany({ where: { relationId: { in: [ended.relationId, moved.relationId, asked.relationId] } } });
    await prisma.mentorshipRelation.deleteMany({ where: { mentorId: newMentor.id } });
    for (const pair of [ended, moved, asked]) await cleanupMenteeWithRelation(pair);
    await cleanupByEmail(admin.email);
    await cleanupByEmail(newMentor.email);
  }
});
