import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { chooseOption } from './helpers/searchSelect';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('admin can bulk-deactivate and bulk-reactivate selected candidates', async ({ page }) => {
  const adminEmail = uniqueEmail('bulk-admin');
  const menteeAEmail = uniqueEmail('bulk-mentee-a');
  const menteeBEmail = uniqueEmail('bulk-mentee-b');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Bulk Admin');
  const menteeA = await seedUser(menteeAEmail, 'x', 'MENTEE', 'Bulk Candidate A');
  const menteeB = await seedUser(menteeBEmail, 'x', 'MENTEE', 'Bulk Candidate B');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto('/admin/candidates');
    // Every candidate is rendered twice — md:hidden mobile list + desktop grid —
    // so name locators have to be scoped to one list to stay strict-mode safe.
    const desktopList = page.getByTestId('candidates-desktop-list');
    await expect(desktopList.getByText('Bulk Candidate A')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId(`candidate-card-${menteeA.id}`).getByRole('checkbox').check();
    await page.getByTestId(`candidate-card-${menteeB.id}`).getByRole('checkbox').check();

    await expect(page.getByText('2 selected')).toBeVisible();
    await page.getByRole('button', { name: /^Deactivate$/i }).click();
    await acceptConfirmDialog(page);

    await expect(async () => {
      const a = await prisma.user.findUnique({ where: { id: menteeA.id } });
      const b = await prisma.user.findUnique({ where: { id: menteeB.id } });
      expect(a?.isActive).toBe(false);
      expect(b?.isActive).toBe(false);
    }).toPass({ timeout: 10_000 });

    // The message about it offers the way back for everybody at once.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => prisma.user.count({ where: { id: { in: [menteeA.id, menteeB.id] }, isActive: true } })).toBe(2);
    await expect(desktopList.getByText('Bulk Candidate A')).toBeVisible();
    for (const m of [menteeA, menteeB]) await page.getByTestId(`candidate-card-${m.id}`).getByRole('checkbox').check();
    await page.getByRole('button', { name: /^Deactivate$/i }).click();
    await acceptConfirmDialog(page);

    // Deactivated candidates leave the default (active) view and move to the
    // Archive tab.
    await expect(desktopList.getByText('Bulk Candidate A')).toHaveCount(0);
    await page.getByTestId('candidates-tab-archived').click();
    await expect(page.getByTestId(`candidate-card-${menteeA.id}`)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Inactive').first()).toBeVisible();

    // The archive offers the way back, and none of the steps for people still worked with.
    await page.getByTestId(`candidate-card-${menteeA.id}`).getByRole('checkbox').check();
    for (const id of ['bulk-deactivate', 'bulk-advance-stage', 'bulk-follow-up', 'bulk-todo']) await expect(page.getByTestId(id)).toHaveCount(0);
    await page.getByTestId('bulk-activate').click();
    await expect.poll(async () => (await prisma.user.findUnique({ where: { id: menteeA.id } }))?.isActive).toBe(true);
    await expect(page.getByTestId(`candidate-card-${menteeA.id}`)).toHaveCount(0);

    // Safety: the endpoint never touches a non-MENTEE account even if targeted.
    const adminUser = await prisma.user.findFirst({ where: { email: adminEmail } });
    const guardRes = await page.request.post('/api/admin/candidates/bulk', {
      data: { candidateIds: [adminUser!.id], action: 'deactivate' },
    });
    const guardBody = await guardRes.json();
    expect(guardBody.updated).toBe(0);
    const adminAfter = await prisma.user.findUnique({ where: { id: adminUser!.id } });
    expect(adminAfter?.isActive).toBe(true);
  } finally {
    await cleanupByEmail(menteeAEmail);
    await cleanupByEmail(menteeBEmail);
    await cleanupByEmail(adminEmail);
  }
});

// Closing accounts from the list does what the switch on the account page does.
// It used to write the flag alone: whoever was closed stayed signed in, and the
// activity entry was lost once the ids no longer fitted its column.
test('closing several accounts signs them out and leaves an entry for each', async ({ page, browser }) => {
  const pw = 'BulkClose123';
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: 'Bulk Close Org', slug: `bulk-close-${stamp}` } });
  const adminEmail = uniqueEmail('bc-admin');
  const emails = Array.from({ length: 9 }, (_, i) => uniqueEmail(`bc-person-${i}`));
  await seedUser(adminEmail, pw, 'ADMIN', 'BC Admin', org.id);
  const people = [];
  for (const [i, email] of emails.entries()) people.push(await seedUser(email, pw, 'MENTEE', `BC Person ${i}`, org.id));
  const [first, unverified] = people;
  await prisma.user.update({ where: { id: first.id }, data: { emailVerified: true } });
  await prisma.user.update({ where: { id: unverified.id }, data: { emailVerified: false } });
  await prisma.trustedDevice.create({
    data: { userId: first.id, tokenHash: `bulk-close-${stamp}`, expiresAt: new Date(stamp + 86_400_000), absoluteExpiresAt: new Date(stamp + 86_400_000) },
  });
  const theirs = await browser.newContext();

  try {
    const theirPage = await theirs.newPage();
    await signInAndSettle(theirPage, first.email, pw, '/portal');
    expect((await theirPage.request.get('/api/profile')).status()).toBe(200);

    await signInAndSettle(page, adminEmail, pw, '/admin');
    await page.goto('/admin/candidates');
    await page.getByTestId(`candidate-card-${first.id}`).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Deactivated: 1' })).toBeVisible();
    const rest = await page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: people.map((p) => p.id), action: 'deactivate' } });
    expect((await rest.json()).updated).toBe(8);

    // The session that was open and the remembered browser are both over.
    expect((await theirPage.request.get('/api/profile')).status()).toBe(401);
    expect(await prisma.trustedDevice.count({ where: { userId: first.id, revokedAt: null } })).toBe(0);
    // A sign-up that never confirmed its address cannot let itself back in with the old link.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: unverified.id } })).pendingApproval).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).pendingApproval).toBe(false);
    const ids = people.map((p) => p.id);
    expect(await prisma.activityLog.count({ where: { action: 'user.deactivated', targetId: { in: ids } } })).toBe(9);

    await page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: ids, action: 'activate' } });
    expect(await prisma.user.count({ where: { id: { in: ids }, isActive: true, pendingApproval: false, deactivatedBy: null } })).toBe(9);
    expect(await prisma.activityLog.count({ where: { action: 'user.activated', targetId: { in: ids } } })).toBe(9);
  } finally {
    await theirs.close();
    for (const email of [...emails, adminEmail]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

/**
 * Bulk owner assignment (#2439).
 *
 * The point of the assertions below is NOT that a column changed. "Owner" in
 * this repo is `MentorshipRelation.mentorId`, and changing it is the transfer
 * rule (#2289, docs/mentor-transfer.md): a pairing with no history may be
 * re-pointed in place, one that carries work must be closed and chained,
 * because interaction logs are attributed through the relation's mentor and a
 * plain `updateMany` would hand one mentor's meetings to another — a hundred
 * at a time. So the same batch is seeded with both shapes, and each is checked
 * for the outcome the rule demands.
 */
test('bulk owner assignment follows the transfer rule per row and reports what actually moved', async ({ page }) => {
  const pw = 'BulkOwnerPass123';
  const adminEmail = uniqueEmail('bo-admin');
  const oldOwnerEmail = uniqueEmail('bo-old');
  const newOwnerEmail = uniqueEmail('bo-new');
  const freshEmail = uniqueEmail('bo-fresh');
  const workedEmail = uniqueEmail('bo-worked');
  const looseEmail = uniqueEmail('bo-loose');

  await seedUser(adminEmail, pw, 'ADMIN', 'Bulk Owner Admin');
  const oldOwner = await seedUser(oldOwnerEmail, 'x', 'MENTOR', 'Bulk Old Owner');
  const newOwner = await seedUser(newOwnerEmail, 'x', 'MENTOR', 'Bulk New Owner');
  const fresh = await seedUser(freshEmail, 'x', 'MENTEE', 'Bulk Fresh Mentee');
  const worked = await seedUser(workedEmail, 'x', 'MENTEE', 'Bulk Worked Mentee');
  // Selected, but owned by nobody: there is no live pairing to re-point, and a
  // checkbox in a grid must not quietly create a mentorship.
  const loose = await seedUser(looseEmail, 'x', 'MENTEE', 'Bulk Loose Mentee');

  const freshRel = await prisma.mentorshipRelation.create({
    data: { mentorId: oldOwner.id, menteeId: fresh.id },
  });
  const workedRel = await prisma.mentorshipRelation.create({
    data: { mentorId: oldOwner.id, menteeId: worked.id, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450' },
  });
  await prisma.interactionLog.create({
    data: { relationId: workedRel.id, date: new Date(), notes: 'Kick-off call', type: 'Meeting' },
  });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // The action needs a destination, and says which field is missing.
    const noOwner = await page.request.post('/api/admin/candidates/bulk', {
      data: { candidateIds: [fresh.id], action: 'assignOwner' },
    });
    expect(noOwner.status()).toBe(400);
    expect((await noOwner.json()).code).toBe('owner_required');

    const res = await page.request.post('/api/admin/candidates/bulk', {
      data: { candidateIds: [fresh.id, worked.id, loose.id], action: 'assignOwner', ownerId: newOwner.id },
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    // Three were selected, two had an owner to change.
    expect(body.updated).toBe(2);
    expect(body.skipped).toBe(1);

    // No history → corrected in place: one row, still ACTIVE, never "completed".
    const freshRows = await prisma.mentorshipRelation.findMany({ where: { menteeId: fresh.id } });
    expect(freshRows).toHaveLength(1);
    expect(freshRows[0].id).toBe(freshRel.id);
    expect(freshRows[0].mentorId).toBe(newOwner.id);
    expect(freshRows[0].status).toBe('ACTIVE');
    // Still live: the lifecycle column's default since #1768, never an end state.
    expect(freshRows[0].lifecycleState).toBe('ACTIVE');

    // History → handed over: the old pairing closes as a reassignment and keeps
    // its interaction, the successor carries the stage and points back at it.
    const workedRows = await prisma.mentorshipRelation.findMany({ where: { menteeId: worked.id } });
    expect(workedRows).toHaveLength(2);
    const closed = workedRows.find((r) => r.id === workedRel.id)!;
    expect(closed.status).toBe('COMPLETED');
    expect(closed.lifecycleState).toBe('ENDED_REASSIGNED');
    expect(closed.endReasonCode).toBe('mentor_unavailable');
    expect(closed.mentorId).toBe(oldOwner.id);
    const successor = workedRows.find((r) => r.id !== workedRel.id)!;
    expect(successor.mentorId).toBe(newOwner.id);
    expect(successor.status).toBe('ACTIVE');
    expect(successor.previousRelationId).toBe(workedRel.id);
    expect(successor.pipelineStatus).toBe('INTERNSHIP_IN_PROGRESS_450');

    // ONE notice per person, not one per row. Both mentees moved to the same
    // incoming owner off the same outgoing one, so the per-row "a mentee was
    // assigned to you" notification (and its e-mail) is suppressed for a batch
    // and replaced by a single summary carrying the count — the same rule the
    // advanceStage branch keeps a `notifiedMentees` set for. Asserted on the
    // rows rather than on mail, which no e2e environment sends.
    const newOwnerNotices = await prisma.notification.findMany({ where: { userId: newOwner.id } });
    expect(newOwnerNotices).toHaveLength(1);
    expect(newOwnerNotices[0].type).toBe('mentorship.bulkAssigned');
    expect((newOwnerNotices[0].params as { count?: number } | null)?.count).toBe(2);
    const oldOwnerNotices = await prisma.notification.findMany({ where: { userId: oldOwner.id } });
    expect(oldOwnerNotices).toHaveLength(1);
    expect(oldOwnerNotices[0].type).toBe('mentorship.bulkReassignedAway');
    expect((oldOwnerNotices[0].params as { count?: number } | null)?.count).toBe(2);
    // The mentee is a different person on every row, so they keep theirs.
    expect(await prisma.notification.count({ where: { userId: fresh.id, type: 'mentorship.mentorChanged' } })).toBe(1);

    // The invariant the whole operation exists to keep: exactly one live mentor.
    for (const menteeId of [fresh.id, worked.id]) {
      const live = await prisma.mentorshipRelation.count({ where: { menteeId, status: 'ACTIVE' } });
      expect(live).toBe(1);
    }
    expect(await prisma.mentorshipRelation.count({ where: { menteeId: loose.id } })).toBe(0);

    // Running it again changes nothing: everybody is already on this owner, so
    // the report says zero rather than counting them a second time.
    const again = await page.request.post('/api/admin/candidates/bulk', {
      data: { candidateIds: [fresh.id, worked.id, loose.id], action: 'assignOwner', ownerId: newOwner.id },
    });
    expect((await again.json()).updated).toBe(0);
  } finally {
    await prisma.mentorshipRelation.deleteMany({
      where: { menteeId: { in: [fresh.id, worked.id, loose.id] } },
    });
    await cleanupByEmail(freshEmail);
    await cleanupByEmail(workedEmail);
    await cleanupByEmail(looseEmail);
    await cleanupByEmail(oldOwnerEmail);
    await cleanupByEmail(newOwnerEmail);
    await cleanupByEmail(adminEmail);
  }
});

/**
 * "My candidates" (#2438) — the quick filter, and the two things that make it
 * usable rather than decorative: it COMPOSES with the other filters instead of
 * replacing them, and it lives in the URL so the view can be pasted to a
 * colleague.
 */
test('the "my candidates" filter composes with search, rides in the URL, and follows a bulk owner change', async ({ page }) => {
  const pw = 'MinePass123';
  const adminEmail = uniqueEmail('mine-admin');
  const otherOwnerEmail = uniqueEmail('mine-other');
  const ownMenteeEmail = uniqueEmail('mine-own');
  const theirMenteeEmail = uniqueEmail('mine-their');

  const admin = await seedUser(adminEmail, pw, 'ADMIN', 'Mine Filter Admin');
  const otherOwner = await seedUser(otherOwnerEmail, 'x', 'MENTOR', 'Mine Other Owner');
  const ownMentee = await seedUser(ownMenteeEmail, 'x', 'MENTEE', 'Minefilter Own Mentee');
  const theirMentee = await seedUser(theirMenteeEmail, 'x', 'MENTEE', 'Minefilter Their Mentee');

  await prisma.mentorshipRelation.create({ data: { mentorId: admin.id, menteeId: ownMentee.id } });
  await prisma.mentorshipRelation.create({ data: { mentorId: otherOwner.id, menteeId: theirMentee.id } });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    const idsOf = async (query: string) => {
      const res = await page.request.get(`/api/candidates?${query}`);
      expect(res.ok()).toBeTruthy();
      const data = await res.json();
      return (data.candidates as { id: string }[]).map((c) => c.id);
    };

    const mineIds = await idsOf('mine=1');
    expect(mineIds).toContain(ownMentee.id);
    expect(mineIds).not.toContain(theirMentee.id);

    // Search alone finds the other owner's mentee…
    expect(await idsOf(`search=${encodeURIComponent('Minefilter Their')}`)).toContain(theirMentee.id);
    // …and the two filters INTERSECT rather than one resetting the other.
    expect(await idsOf(`mine=1&search=${encodeURIComponent('Minefilter Their')}`)).toHaveLength(0);
    expect(await idsOf(`mine=1&search=${encodeURIComponent('Minefilter Own')}`)).toEqual([ownMentee.id]);

    await page.goto('/admin/candidates');
    await expect(page.getByTestId(`candidate-card-${ownMentee.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`candidate-card-${theirMentee.id}`)).toBeVisible();

    await page.getByTestId('candidates-mine-filter').click();
    await expect(page).toHaveURL(/mine=1/);
    await expect(page.getByTestId(`candidate-card-${theirMentee.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`candidate-card-${ownMentee.id}`)).toBeVisible();

    // Shareable: the same URL opened fresh comes back filtered.
    await page.reload();
    await expect(page.getByTestId('candidates-mine-filter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`candidate-card-${ownMentee.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`candidate-card-${theirMentee.id}`)).toHaveCount(0);

    // The stage chip and this toggle live in the same address bar, and clearing
    // one must not take the other with it: that is the "shareable view" the
    // issue asks for, and the chip used to replace the whole query string.
    await page.goto('/admin/candidates?status=APPLICATION_100&mine=1');
    await expect(page.getByTestId('candidates-status-filter-chip')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('candidates-mine-filter')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('candidates-status-filter-chip').getByRole('button', { name: 'clear filter' }).click();
    await expect(page).toHaveURL(/mine=1/);
    await expect(page).not.toHaveURL(/status=/);
    await expect(page.getByTestId('candidates-mine-filter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`candidate-card-${theirMentee.id}`)).toHaveCount(0);

    // Back to everything, then hand the other owner's mentee over through the
    // existing selection bar — the same control an operator uses.
    await page.getByTestId('candidates-mine-filter').click();
    await expect(page).not.toHaveURL(/mine=1/);
    const theirCard = page.getByTestId(`candidate-card-${theirMentee.id}`);
    await expect(theirCard).toBeVisible({ timeout: 15_000 });
    await theirCard.getByRole('checkbox').check();
    await chooseOption(page, 'bulk-owner-select', { value: admin.id, label: admin.fullName });
    await page.getByTestId('bulk-assign-owner').click();
    await expect(page.getByTestId('bulk-tag-note')).toContainText('1 reassigned', { timeout: 15_000 });

    await expect(async () => {
      const live = await prisma.mentorshipRelation.findFirst({
        where: { menteeId: theirMentee.id, status: 'ACTIVE' },
      });
      expect(live?.mentorId).toBe(admin.id);
    }).toPass({ timeout: 10_000 });

    // And now they are "mine".
    await page.getByTestId('candidates-mine-filter').click();
    await expect(page.getByTestId(`candidate-card-${theirMentee.id}`)).toBeVisible({ timeout: 15_000 });
  } finally {
    await prisma.mentorshipRelation.deleteMany({
      where: { menteeId: { in: [ownMentee.id, theirMentee.id] } },
    });
    await cleanupByEmail(ownMenteeEmail);
    await cleanupByEmail(theirMenteeEmail);
    await cleanupByEmail(otherOwnerEmail);
    await cleanupByEmail(adminEmail);
  }
});

// One follow-up day for everybody ticked, written as the follow-up panel writes
// it: whoever has words for the next step keeps them, whoever has no live record
// is counted as left out, and the card shows the day.
test('admin plans one follow-up day for several candidates', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Plan ${stamp}`, slug: `plan-${stamp}` } });
  const emails = ['admin', 'mentor', 'a', 'b', 'free'].map((n) => uniqueEmail(`plan-${n}`));
  try {
    await seedUser(emails[0], 'AdminPass123', 'ADMIN', 'Plan Admin', org.id);
    const mentor = await seedUser(emails[1], 'AdminPass123', 'MENTOR', 'Plan Mentor', org.id);
    const [a, b, free] = await Promise.all([2, 3, 4].map((i) => seedUser(emails[i], 'x', 'MENTEE', `Plan Person ${i}`, org.id)));
    const relA = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: a.id, nextActionNote: 'Ask for the CV' } });
    const relB = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: b.id } });

    await signInAndSettle(page, emails[0], 'AdminPass123', '/admin');
    await page.goto('/admin/candidates');
    for (const p of [a, b, free]) await page.getByTestId(`candidate-card-${p.id}`).getByRole('checkbox').check();
    await page.getByTestId('bulk-follow-up').click();
    const dialog = page.getByTestId('bulk-follow-up-dialog');
    await expect(dialog).toContainText('Follow-up for 3 people');
    await page.getByTestId('bulk-follow-up-date').fill('2031-05-12');
    await page.getByTestId('bulk-follow-up-confirm').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('bulk-tag-note')).toContainText('Follow-ups planned: 2. Left out because nobody looks after them yet: 1.');
    await expect(page.getByTestId(`candidate-card-${a.id}`).getByTestId('follow-up-chip')).toBeVisible();
    await expect(page.getByTestId(`candidate-card-${free.id}`).getByTestId('follow-up-chip')).toHaveCount(0);

    const rows = await prisma.mentorshipRelation.findMany({ where: { orgId: org.id }, select: { id: true, nextActionAt: true, nextActionNote: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(relA.id)).toMatchObject({ nextActionAt: new Date('2031-05-12T00:00:00Z'), nextActionNote: 'Ask for the CV' });
    expect(byId.get(relB.id)!.nextActionAt).toEqual(new Date('2031-05-12T00:00:00Z'));
    expect(await prisma.followUpEvent.count({ where: { relation: { orgId: org.id } } })).toBe(2);

    // The filter's follow-up queues: who has none, and whose day has passed.
    const listed = async (status: string) =>
      ((await (await page.request.get(`/api/candidates?status=${status}`)).json()).candidates as { id: string }[]).map((c) => c.id);
    await prisma.mentorshipRelation.update({ where: { id: relA.id }, data: { nextActionAt: new Date(Date.now() - 3 * 86_400_000) } });
    await prisma.mentorshipRelation.update({ where: { id: relB.id }, data: { nextActionAt: null } });
    expect(await listed('follow-up-late')).toEqual([a.id]);
    expect(await listed('no-follow-up')).toEqual([b.id]);
    // Two of them read by their day, the longest overdue first; a picked order still wins.
    await prisma.mentorshipRelation.update({ where: { id: relB.id }, data: { nextActionAt: new Date(Date.now() - 9 * 86_400_000) } });
    expect(await listed('follow-up-late')).toEqual([b.id, a.id]);
    expect(await listed('follow-up-late&page=2&pageSize=1')).toEqual([a.id]);
    expect((await listed('follow-up-late&sort=oldest')).sort()).toEqual([a.id, b.id].sort());
    await prisma.mentorshipRelation.update({ where: { id: relB.id }, data: { nextActionAt: null } });
    await page.getByTestId('candidates-stage-filter').selectOption('follow-up-late');
    await expect(page.getByTestId('candidates-status-filter-chip')).toContainText('Follow-up overdue');
    await expect(page.getByTestId(`candidate-card-${b.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`candidate-card-${a.id}`)).toBeVisible();

    const bad = await page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: [a.id], action: 'followUp', dueOn: '2031-02-30' } });
    expect(bad.status()).toBe(400);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});

test('admin puts several candidates into a cohort at once', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `Bulk Cohort ${k} ${stamp}`, slug: `bcoh-${k}-${stamp}` } })));
  const emails = ['admin', 'mentor', 'a', 'b', 'c'].map((n) => uniqueEmail(`bcoh-${n}`));
  try {
    await seedUser(emails[0], 'AdminPass123', 'ADMIN', 'Cohort Admin', org.id);
    const mentor = await seedUser(emails[1], 'x', 'MENTOR', 'Cohort Mentor', org.id);
    const [a, b, alone] = [
      await seedUser(emails[2], 'x', 'MENTEE', 'Cohort Person A', org.id),
      await seedUser(emails[3], 'x', 'MENTEE', 'Cohort Person B', org.id),
      await seedUser(emails[4], 'x', 'MENTEE', 'Cohort Person C', org.id),
    ];
    const old = await prisma.cohort.create({ data: { orgId: org.id, name: 'Autumn Intake' } });
    const spring = await prisma.cohort.create({ data: { orgId: org.id, name: 'Spring Intake' } });
    await prisma.setting.create({ data: { orgId: org.id, programId: spring.id, key: 'relationDefaultDurationMonths', value: '3' } });
    await prisma.cohort.create({ data: { orgId: org.id, name: 'Long Over', archivedAt: new Date() } });
    const foreign = await prisma.cohort.create({ data: { orgId: other.id, name: 'Foreign Intake' } });
    const startDate = new Date('2036-01-10T00:00:00Z');
    const agreed = new Date('2036-09-30T00:00:00Z');
    const relA = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: a.id, startDate } });
    const relB = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: b.id, startDate, cohortId: old.id, expectedEndDate: agreed } });

    await signInAndSettle(page, emails[0], 'AdminPass123', '/admin');
    await page.goto('/admin/candidates');
    for (const person of [a, b, alone]) await page.getByTestId(`candidate-card-${person.id}`).getByRole('checkbox').check();
    await expect(page.getByTestId('bulk-set-program')).toBeDisabled();
    await chooseOption(page, 'bulk-program-select', { value: spring.id, label: 'Spring Intake' });
    await page.getByTestId('bulk-set-program').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('bulk-tag-note')).toContainText('Added to the cohort: 2.');
    await expect(page.getByTestId('bulk-tag-note')).toContainText(': 1.');

    const rows = await prisma.mentorshipRelation.findMany({ where: { orgId: org.id } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    // The cohort's length fills what was not agreed; an end already agreed stays.
    expect(byId.get(relA.id)).toMatchObject({ cohortId: spring.id, expectedEndDate: new Date('2036-04-10T00:00:00Z') });
    expect(byId.get(relB.id)).toMatchObject({ cohortId: spring.id, expectedEndDate: agreed });
    expect(await prisma.activityLog.count({ where: { action: 'relation.updated', targetId: { in: [relA.id, relB.id] } } })).toBe(2);

    const bad = await page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: [a.id], action: 'setProgram', cohortId: foreign.id } });
    expect(bad.status()).toBe(404);
  } finally {
    const orgIds = [org.id, other.id];
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.cohort.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});
