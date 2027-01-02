import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

// Duplicate candidate detection & merge (#841). Full-suite spec — deliberately
// NOT tagged @smoke: it seeds a whole record graph (relations, logs, reports,
// documents, consents) to prove the merge moves every last row.

const ADMIN_PASSWORD = 'AdminPass123!';
const MENTOR_PASSWORD = 'MentorPass123!';

// Everything seeded here is tracked and torn down once in afterAll, so a
// mid-test failure never leaves residue that would pollute the next run's
// duplicate scan.
const seededEmails: string[] = [];
const createdMenteeIds: string[] = [];
const adminIds: string[] = [];
let orgId: string | null = null;

function trackEmail(prefix: string) {
  const email = uniqueEmail(prefix);
  seededEmails.push(email);
  return email;
}

async function signIn(page: Page, email: string, password: string, landing: string) {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname.startsWith(landing), { timeout: 20_000 });
}

test.afterAll(async () => {
  // Mentees created through the API have generated placeholder emails — delete
  // them by id (relations first: statusChanges & co. die with the relation).
  for (const id of createdMenteeIds) {
    await prisma.mentorshipRelation.deleteMany({ where: { OR: [{ menteeId: id }, { mentorId: id }] } });
    await prisma.user.delete({ where: { id } }).catch(() => {});
  }
  for (const email of seededEmails) {
    await cleanupByEmail(email);
  }
  // AuditLog/ActivityLog rows have no FK to the user — sweep them by actor.
  if (adminIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: adminIds } } });
    await prisma.activityLog.deleteMany({ where: { actorId: { in: adminIds } } });
  }
  if (orgId) {
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  }
  await prisma.$disconnect();
});

test('merge moves every linked record and deletes the duplicate', async ({ page }) => {
  const admin = await seedUser(trackEmail('dupmerge-admin'), ADMIN_PASSWORD, 'ADMIN', 'DupMerge Admin');
  adminIds.push(admin.id);
  const mentor = await seedUser(trackEmail('dupmerge-mentor'), MENTOR_PASSWORD, 'MENTOR', 'DupMerge Mentor');
  // Same person through two doors: identical name modulo Turkish characters
  // (normalizeNameKey folds Ç/ğ/ı), same university.
  const primary = await seedUser(trackEmail('dupmerge-primary'), 'MenteePass123!', 'MENTEE', 'Çağrı Yılmaz');
  const duplicate = await seedUser(trackEmail('dupmerge-dup'), 'MenteePass123!', 'MENTEE', 'Cagri Yilmaz');
  await prisma.user.update({ where: { id: primary.id }, data: { university: 'Hacettepe Üniversitesi' } });
  await prisma.user.update({ where: { id: duplicate.id }, data: { university: 'Hacettepe Universitesi' } });

  // WeeklyReport.orgId is required (FK to Organization) even though the users
  // themselves live in the null default org — a throwaway org anchors it.
  const org = await prisma.organization.create({
    data: { name: 'DupMerge E2E Org', slug: `dupmerge-e2e-${Date.now()}` },
  });
  orgId = org.id;

  // BOTH mentees relate to the SAME mentor — the collapse path: after
  // re-pointing, the duplicate's relation folds into the primary's.
  const relP = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: primary.id },
  });
  const relD = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: duplicate.id },
  });

  // The full graph hanging off the duplicate that must survive the merge.
  const log = await prisma.interactionLog.create({
    data: { relationId: relD.id, date: new Date(), notes: 'Kickoff call before the merge', type: 'Meeting' },
  });
  const statusChange = await prisma.statusChange.create({
    data: { relationId: relD.id, fromStatus: 'APPLICATION_100', toStatus: 'APPROVAL_PENDING_220', changedById: mentor.id },
  });
  const weeklyReport = await prisma.weeklyReport.create({
    data: { orgId: org.id, relationId: relD.id, weekStart: new Date('2026-01-05'), summary: 'First week summary' },
  });
  const evaluation = await prisma.evaluation.create({
    data: { relationId: relD.id, authorId: mentor.id, comment: 'Interim evaluation' },
  });
  const goal = await prisma.goal.create({
    data: { relationId: relD.id, title: 'Finish the CV draft' },
  });
  const notification = await prisma.notification.create({
    data: { userId: duplicate.id, type: 'duplicate.suspected', params: { name: duplicate.fullName } },
  });
  const document = await prisma.document.create({
    data: {
      ownerId: duplicate.id,
      uploaderId: mentor.id,
      type: 'OTHER',
      title: 'Internship contract',
      filename: 'contract.pdf',
      contentType: 'application/pdf',
      size: 4,
      data: Buffer.from('test'),
    },
  });
  const consent = await prisma.userConsent.create({
    data: { userId: duplicate.id, type: 'PRIVACY_POLICY', grantedAt: new Date() },
  });

  // Canonical skill rows (#1822): both hold React — the primary self-rated 2,
  // the duplicate mentor-confirmed 4 with one history row; only the
  // duplicate holds Go. The merge must keep the confirmed level and the
  // history, and move Go as is.
  const react = await prisma.skill.create({ data: { orgId: org.id, key: 'react', labelEn: 'React', labelTr: 'React', labelDe: 'React' } });
  const go = await prisma.skill.create({ data: { orgId: org.id, key: 'go', labelEn: 'Go', labelTr: 'Go', labelDe: 'Go' } });
  const confirmedAt = new Date('2026-10-01T00:00:00Z');
  const primaryReact = await prisma.userSkill.create({ data: { userId: primary.id, skillId: react.id, level: 2, levelSource: 'SELF' } });
  const dupReact = await prisma.userSkill.create({
    data: { userId: duplicate.id, skillId: react.id, level: 4, levelSource: 'MENTOR', verifiedById: mentor.id, verifiedAt: confirmedAt },
  });
  await prisma.userSkillLevelChange.create({ data: { userSkillId: dupReact.id, fromLevel: 3, toLevel: 4, source: 'MENTOR', changedById: mentor.id } });
  const dupGo = await prisma.userSkill.create({ data: { userId: duplicate.id, skillId: go.id, level: 3, levelSource: 'SELF' } });

  await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');

  const res = await page.request.post('/api/admin/duplicates/merge', {
    data: {
      primaryId: primary.id,
      duplicateId: duplicate.id,
      // The confirmation gate wants the ABSORBED record's exact name.
      confirmName: duplicate.fullName,
      adminPassword: ADMIN_PASSWORD,
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  // The duplicate row is gone.
  expect(await prisma.user.findUnique({ where: { id: duplicate.id } })).toBeNull();

  // Skill rows: React folded into the primary's row with the confirmed level
  // and the history; Go moved as is.
  const reactAfter = await prisma.userSkill.findUnique({ where: { id: primaryReact.id } });
  expect(reactAfter).toMatchObject({ userId: primary.id, level: 4, levelSource: 'MENTOR', verifiedById: mentor.id });
  expect(await prisma.userSkill.findUnique({ where: { id: dupReact.id } })).toBeNull();
  expect(await prisma.userSkillLevelChange.count({ where: { userSkillId: primaryReact.id } })).toBe(1);
  expect(await prisma.userSkill.findUnique({ where: { id: dupGo.id } })).toMatchObject({ userId: primary.id, level: 3 });

  // The two relations to the same mentor collapsed into exactly one — the
  // primary's original relation survives.
  const relations = await prisma.mentorshipRelation.findMany({
    where: { mentorId: mentor.id, menteeId: primary.id },
  });
  expect(relations).toHaveLength(1);
  expect(relations[0].id).toBe(relP.id);
  expect(await prisma.mentorshipRelation.findUnique({ where: { id: relD.id } })).toBeNull();

  // Every relation child now hangs off the surviving relation.
  expect((await prisma.interactionLog.findUnique({ where: { id: log.id } }))?.relationId).toBe(relP.id);
  expect((await prisma.statusChange.findUnique({ where: { id: statusChange.id } }))?.relationId).toBe(relP.id);
  expect((await prisma.weeklyReport.findUnique({ where: { id: weeklyReport.id } }))?.relationId).toBe(relP.id);
  expect((await prisma.evaluation.findUnique({ where: { id: evaluation.id } }))?.relationId).toBe(relP.id);
  expect((await prisma.goal.findUnique({ where: { id: goal.id } }))?.relationId).toBe(relP.id);

  // Per-user rows were re-pointed at the primary.
  expect((await prisma.notification.findUnique({ where: { id: notification.id } }))?.userId).toBe(primary.id);
  expect((await prisma.document.findUnique({ where: { id: document.id } }))?.ownerId).toBe(primary.id);

  // UserConsent is @@unique([userId, type]) — the primary had none of this
  // type, so the duplicate's row was moved (deduped otherwise); either way the
  // primary now carries the consent.
  const movedConsent = await prisma.userConsent.findUnique({
    where: { userId_type: { userId: primary.id, type: 'PRIVACY_POLICY' } },
  });
  expect(movedConsent).not.toBeNull();
  expect(movedConsent?.id).toBe(consent.id);

  // The merge is audited: which record absorbed which, by whom.
  const audit = await prisma.auditLog.findFirst({
    where: { action: 'USER_MERGE', targetId: primary.id, detail: { contains: duplicate.id } },
  });
  expect(audit).not.toBeNull();
  expect(audit?.actorId).toBe(admin.id);
});

// #419 — the coverage hole: the spec above deliberately seeds BOTH accounts to
// the SAME mentor (the collapse path), so the divergent-mentor branch of
// mergeUsers' menteeId re-point had never been executed by a test. That branch
// used to carry the duplicate's ACTIVE relation over ALONGSIDE the primary's,
// leaving one mentee with two active mentors — silently, in the one operation
// that cannot be undone. Two mentors each entering the same person is exactly
// the duplicate scenario, which makes it the most likely producer in practice.
test('merging two records whose active mentors differ is refused, and nothing is written', async ({ page }) => {
  const admin = await seedUser(trackEmail('divmerge-admin'), ADMIN_PASSWORD, 'ADMIN', 'DivMerge Admin');
  adminIds.push(admin.id);
  const mentorA = await seedUser(trackEmail('divmerge-mentor-a'), MENTOR_PASSWORD, 'MENTOR', 'DivMerge Mentor A');
  const mentorB = await seedUser(trackEmail('divmerge-mentor-b'), MENTOR_PASSWORD, 'MENTOR', 'DivMerge Mentor B');
  const primary = await seedUser(trackEmail('divmerge-primary'), 'MenteePass123!', 'MENTEE', 'Deniz Şahin');
  const duplicate = await seedUser(trackEmail('divmerge-dup'), 'MenteePass123!', 'MENTEE', 'Deniz Sahin');

  const relP = await prisma.mentorshipRelation.create({
    data: { mentorId: mentorA.id, menteeId: primary.id, status: 'ACTIVE' },
  });
  const relD = await prisma.mentorshipRelation.create({
    data: { mentorId: mentorB.id, menteeId: duplicate.id, status: 'ACTIVE' },
  });
  // History hanging off the losing relation: it must be intact afterwards, since
  // the whole point of refusing is that no data decision was taken.
  const log = await prisma.interactionLog.create({
    data: { relationId: relD.id, date: new Date(), notes: 'Call with mentor B', type: 'Meeting' },
  });

  await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');

  const res = await page.request.post('/api/admin/duplicates/merge', {
    data: {
      primaryId: primary.id,
      duplicateId: duplicate.id,
      confirmName: duplicate.fullName,
      adminPassword: ADMIN_PASSWORD,
    },
  });
  expect(res.status()).toBe(409);
  const body = await res.json();
  expect(body.code).toBe('active_mentor_conflict');
  // "Close one first" is not actionable without saying which two mentors clash.
  expect([body.detail.primaryMentorName, body.detail.duplicateMentorName].sort()).toEqual(
    [mentorA.fullName, mentorB.fullName].sort()
  );

  // The transaction rolled back — the real assertion, because a merge is
  // otherwise irreversible: both user rows, both relations and the child row
  // are all exactly as they were.
  expect(await prisma.user.findUnique({ where: { id: duplicate.id } })).not.toBeNull();
  expect(await prisma.user.findUnique({ where: { id: primary.id } })).not.toBeNull();
  const relations = await prisma.mentorshipRelation.findMany({
    where: { id: { in: [relP.id, relD.id] } },
    orderBy: { id: 'asc' },
  });
  expect(relations).toHaveLength(2);
  expect(relations.every((r) => r.status === 'ACTIVE')).toBe(true);
  expect(relations.find((r) => r.id === relD.id)?.menteeId).toBe(duplicate.id);
  expect((await prisma.interactionLog.findUnique({ where: { id: log.id } }))?.relationId).toBe(relD.id);

  // And the documented remediation works: one mentor closes their mentorship
  // through the normal path, then the same merge goes through.
  await prisma.mentorshipRelation.update({
    where: { id: relD.id },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });
  const retry = await page.request.post('/api/admin/duplicates/merge', {
    data: {
      primaryId: primary.id,
      duplicateId: duplicate.id,
      confirmName: duplicate.fullName,
      adminPassword: ADMIN_PASSWORD,
    },
  });
  expect(retry.ok(), await retry.text()).toBeTruthy();
  expect(await prisma.user.findUnique({ where: { id: duplicate.id } })).toBeNull();
  // Exactly one ACTIVE mentorship survives on the primary, and the closed one's
  // history came with it rather than being deleted.
  expect(await prisma.mentorshipRelation.count({ where: { menteeId: primary.id, status: 'ACTIVE' } })).toBe(1);
  expect((await prisma.interactionLog.findUnique({ where: { id: log.id } }))?.relationId).toBe(relD.id);
  expect((await prisma.mentorshipRelation.findUnique({ where: { id: relD.id } }))?.menteeId).toBe(primary.id);
});

// #4285 — everything added to the schema after #841 went with the absorbed row
// (`onDelete: Cascade`). The inventory itself is compared with the schema by
// scripts/test/merge-coverage.test.mjs; this proves the merge acts on it.
test('a merge keeps applications, placements, tags, custom fields, seats and notes', async ({ page }) => {
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: 'KeepMerge E2E Org', slug: `keepmerge-e2e-${stamp}` } });
  try {
    const inOrg = async (prefix: string, password: string, role: 'ADMIN' | 'MENTOR' | 'MENTEE', name: string) => {
      const user = await seedUser(trackEmail(prefix), password, role, name);
      return prisma.user.update({ where: { id: user.id }, data: { orgId: org.id } });
    };
    const admin = await inOrg('keepmerge-admin', ADMIN_PASSWORD, 'ADMIN', 'KeepMerge Admin');
    adminIds.push(admin.id);
    const mentor = await inOrg('keepmerge-mentor', MENTOR_PASSWORD, 'MENTOR', 'KeepMerge Mentor');
    const primary = await inOrg('keepmerge-primary', 'MenteePass123!', 'MENTEE', 'Aylin Demir');
    const duplicate = await inOrg('keepmerge-dup', 'MenteePass123!', 'MENTEE', 'Aylin Demır');
    const waiting = await inOrg('keepmerge-wait', 'MenteePass123!', 'MENTEE', 'Waiting Person');
    // The two records name each other: neither may end up referring themselves.
    await prisma.user.update({ where: { id: primary.id }, data: { referredById: duplicate.id } });

    // Same mentor: the primary's mentorship is over, the duplicate's is running.
    const ended = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, mentorId: mentor.id, menteeId: primary.id, status: 'COMPLETED', completedAt: new Date(), startDate: new Date('2026-01-01') },
    });
    const running = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, mentorId: mentor.id, menteeId: duplicate.id, status: 'ACTIVE', pipelineStatus: 'HIREABLE_600' },
    });
    const note = await prisma.sessionNote.create({ data: { relationId: ended.id, body: 'What we agreed on', createdById: mentor.id } });
    const placement = await prisma.placement.create({
      data: { orgId: org.id, relationId: ended.id, menteeId: primary.id, placedAt: new Date(), feeMinor: 250000, feeCurrency: 'EUR' },
    });
    // The same imported entry on both: a unique key that used to end in a 500.
    for (const relationId of [ended.id, running.id]) {
      await prisma.interactionLog.create({ data: { relationId, date: new Date(), notes: 'Imported call', type: 'Meeting', sourceRef: `import-${stamp}` } });
    }
    // Restrict: the duplicate changed a lifecycle state once, and could not be deleted.
    const lifecycle = await prisma.relationLifecycleEvent.create({
      data: { relationId: running.id, fromState: 'ACTIVE', toState: 'PAUSED', changedById: duplicate.id },
    });

    const company = await prisma.company.create({ data: { orgId: org.id, name: 'KeepMerge Co' } });
    const role = (title: string) => prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title, openings: 1 } });
    const [both, onlyDup] = [await role('Both applied'), await role('Only the duplicate')];
    const apply = (requisitionId: string, menteeId: string, stage: string) =>
      prisma.application.create({
        data: { orgId: org.id, companyId: company.id, requisitionId, menteeId, stage, events: { create: { toStage: stage, actorId: menteeId } } },
      });
    await apply(both.id, primary.id, 'APPLIED');
    const further = await apply(both.id, duplicate.id, 'INTERVIEW');
    const single = await apply(onlyDup.id, duplicate.id, 'SCREENING');

    const [shared, extra] = await Promise.all(['shared', 'extra'].map((name) => prisma.tag.create({ data: { orgId: org.id, name } })));
    await prisma.userTag.createMany({
      data: [
        { userId: primary.id, tagId: shared.id },
        { userId: duplicate.id, tagId: shared.id },
        { userId: duplicate.id, tagId: extra.id },
      ],
    });
    const attribute = await prisma.orgAttribute.create({
      data: { orgId: org.id, key: 'track', labelEn: 'Track', labelTr: 'Track', labelDe: 'Track', type: 'TEXT' },
    });
    await prisma.userAttributeValue.create({ data: { orgId: org.id, userId: duplicate.id, attributeId: attribute.id, value: 'Backend' } });

    // Both records hold a seat at a full session: one is given back, and the
    // person at the head of the queue gets it.
    const event = await prisma.programEvent.create({
      data: {
        orgId: org.id, title: 'Office hours', startsAt: new Date(stamp + 7 * 86_400_000), timeZone: 'Europe/Berlin',
        capacity: 2, seatsTaken: 2, hostId: mentor.id, createdById: mentor.id, publishedAt: new Date(),
      },
    });
    await prisma.eventRegistration.createMany({
      data: [
        { eventId: event.id, userId: primary.id, state: 'REGISTERED' },
        { eventId: event.id, userId: duplicate.id, state: 'REGISTERED' },
        { eventId: event.id, userId: waiting.id, state: 'WAITLISTED' },
      ],
    });

    await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');
    const res = await page.request.post('/api/admin/duplicates/merge', {
      data: { primaryId: primary.id, duplicateId: duplicate.id, confirmName: duplicate.fullName, adminPassword: ADMIN_PASSWORD },
    });
    expect(res.ok(), await res.text()).toBeTruthy();

    // One relation is left, and it is the running one, at its stage.
    const relations = await prisma.mentorshipRelation.findMany({ where: { menteeId: primary.id } });
    expect(relations.map((r) => [r.id, r.status, r.pipelineStatus])).toEqual([[running.id, 'ACTIVE', 'HIREABLE_600']]);
    expect((await prisma.sessionNote.findUnique({ where: { id: note.id } }))?.relationId).toBe(running.id);
    expect(await prisma.placement.findUnique({ where: { id: placement.id } })).toMatchObject({ relationId: running.id, menteeId: primary.id, feeMinor: 250000 });
    expect(await prisma.interactionLog.count({ where: { relationId: running.id } })).toBe(1);
    expect((await prisma.relationLifecycleEvent.findUnique({ where: { id: lifecycle.id } }))?.changedById).toBe(primary.id);

    const applications = await prisma.application.findMany({ where: { menteeId: primary.id }, include: { events: true } });
    expect(applications.map((a) => a.id).sort()).toEqual([further.id, single.id].sort());
    expect(applications.find((a) => a.id === further.id)).toMatchObject({ stage: 'INTERVIEW' });
    expect(applications.find((a) => a.id === further.id)?.events).toHaveLength(2);

    expect((await prisma.userTag.findMany({ where: { userId: primary.id } })).map((t) => t.tagId).sort()).toEqual([shared.id, extra.id].sort());
    expect(await prisma.userAttributeValue.findFirst({ where: { userId: primary.id } })).toMatchObject({ value: 'Backend' });
    expect((await prisma.user.findUnique({ where: { id: primary.id } }))?.referredById).toBeNull();

    const seats = await prisma.eventRegistration.findMany({ where: { eventId: event.id, state: 'REGISTERED' } });
    expect(seats.map((s) => s.userId).sort()).toEqual([primary.id, waiting.id].sort());
    expect((await prisma.programEvent.findUnique({ where: { id: event.id } }))?.seatsTaken).toBe(2);
  } finally {
    for (const email of [...seededEmails]) if (email.startsWith('keepmerge')) await cleanupByEmail(email);
    await prisma.programEvent.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

// #4331 — the comparison, the choice per field, the login, and ruling a pair out.
test('compare, choose a field, keep the login; a ruled-out pair leaves the list and comes back', async ({ page }) => {
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: 'CompareMerge E2E Org', slug: `comparemerge-e2e-${stamp}` } });
  try {
    const admin = await seedUser(trackEmail('comparemerge-admin'), ADMIN_PASSWORD, 'ADMIN', 'CompareMerge Admin');
    adminIds.push(admin.id);
    const mentor = await seedUser(trackEmail('comparemerge-mentor'), MENTOR_PASSWORD, 'MENTOR', 'CompareMerge Mentor');
    // Typed in by the mentor first: no address, no password, but the history.
    const standIn = `mentee.comparemerge.${stamp.toString(16)}@import.local`;
    seededEmails.push(standIn);
    const typed = await prisma.user.create({
      data: { email: standIn, password: '!created-no-login', role: 'MENTEE', fullName: 'Selin Kaya', orgId: org.id, city: 'Köln', phone: '+49 170 1112233' },
    });
    const ownEmail = trackEmail('comparemerge-own');
    const own = await seedUser(ownEmail, 'MenteePass123!', 'MENTEE', 'Selin Kaya');
    await prisma.user.updateMany({ where: { id: { in: [admin.id, mentor.id, own.id] } }, data: { orgId: org.id } });
    await prisma.user.update({ where: { id: own.id }, data: { city: 'Berlin', phone: '0170 1112233', department: 'Informatik' } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: typed.id } });

    await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');
    await page.goto('/admin/duplicates');
    const card = page.getByTestId('duplicate-pair');
    await expect(card).toHaveCount(1);

    await card.getByTestId('duplicate-dismiss').click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('empty-duplicates')).toBeVisible();
    await page.getByTestId('duplicates-toggle-dismissed').click();
    await expect(card).toHaveCount(1);
    await card.getByTestId('duplicate-dismiss').click();
    await expect(card).toHaveCount(0);
    await page.getByTestId('duplicates-toggle-dismissed').click();
    await expect(card).toHaveCount(1);

    await card.getByRole('button').first().click();
    const form = page.getByTestId('merge-form');
    await expect(form.getByTestId(`merge-related-${typed.id}`)).toContainText('CompareMerge Mentor');
    // The account the person signs in to is suggested, although it is newer.
    const keep = form.locator('input[name^="keep-"]');
    await expect(keep.nth(1)).toBeChecked();
    await expect(form.getByTestId('merge-takes-login')).toHaveCount(0);
    // The admin decides otherwise: the login then has to come along.
    await keep.nth(0).check();
    await expect(form.getByTestId('merge-takes-login')).toBeVisible();
    await expect(form.getByTestId('merge-filled')).toBeVisible();
    const city = form.getByTestId('merge-field-city');
    await city.getByText('Berlin').click();
    await form.getByTestId('merge-confirm-name').fill('Selin Kaya');
    await form.getByTestId('merge-admin-password').fill(ADMIN_PASSWORD);
    await form.locator('button').first().click();
    await expect(page.getByTestId('toast-stack')).toContainText(/merged/i);

    const kept = await prisma.user.findUniqueOrThrow({ where: { id: typed.id } });
    expect(kept).toMatchObject({ email: ownEmail, city: 'Berlin', phone: '+49 170 1112233', department: 'Informatik' });
    expect(kept.password).not.toMatch(/^!/);
    expect(await prisma.user.findUnique({ where: { id: own.id } })).toBeNull();

    // Another tenant's records are not there.
    const foreign = await seedUser(trackEmail('comparemerge-foreign'), 'MenteePass123!', 'MENTEE', 'Foreign Person');
    const peek = await page.request.get(`/api/admin/duplicates/preview?a=${typed.id}&b=${foreign.id}`);
    expect(peek.status()).toBe(404);
    const rule = await page.request.post('/api/admin/duplicates/dismiss', { data: { aId: typed.id, bId: foreign.id } });
    expect(rule.status()).toBe(404);
  } finally {
    for (const email of [...seededEmails]) if (email.includes('comparemerge')) await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

// #4352: the company tab. Two entries for one account, with something on each.
test('two entries of one company: compare, merge, and nothing on either is lost', async ({ page }) => {
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: 'CompanyMerge E2E Org', slug: `companymerge-e2e-${stamp}` } });
  const other = await prisma.organization.create({ data: { name: 'CompanyMerge Other Org', slug: `companymerge-other-${stamp}` } });
  try {
    const admin = await seedUser(trackEmail('companymerge-admin'), ADMIN_PASSWORD, 'ADMIN', 'CompanyMerge Admin');
    adminIds.push(admin.id);
    const mentor = await seedUser(trackEmail('companymerge-mentor'), MENTOR_PASSWORD, 'MENTOR', 'CompanyMerge Mentor');
    const mentee = await seedUser(trackEmail('companymerge-mentee'), 'MenteePass123!', 'MENTEE', 'CompanyMerge Mentee');
    const login = await seedUser(trackEmail('companymerge-login'), 'CompanyPass123!', 'COMPANY', 'CompanyMerge Login');
    await prisma.user.updateMany({ where: { id: { in: [admin.id, mentor.id, mentee.id, login.id] } }, data: { orgId: org.id } });

    const fed = await prisma.company.create({
      data: { orgId: org.id, name: 'Nordlicht Handel GmbH', externalId: `ext-${stamp}`, createdBySource: 'demo-feed', contactName: 'Eva Weber', contactEmail: 'eva@nordlicht.test', industry: 'Retail' },
    });
    const typed = await prisma.company.create({
      data: { orgId: org.id, name: 'Nordlicht Handel', vatId: `DE${stamp}`, slug: 'nordlicht', websiteUrl: 'https://www.nordlicht.test', contactName: 'Jan Kaya', contactEmail: 'jan@nordlicht.test', industry: 'Wholesale' },
    });
    const foreign = await prisma.company.create({ data: { orgId: other.id, name: 'Nordlicht Handel' } });

    await prisma.user.update({ where: { id: login.id }, data: { companyId: typed.id } });
    await prisma.companyMembership.create({ data: { orgId: org.id, companyId: typed.id, userId: login.id, seatRole: 'OWNER' } });
    const relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: typed.id } });
    await prisma.accountNote.create({ data: { orgId: org.id, companyId: typed.id, body: 'Called, wants a quote', happenedAt: new Date() } });
    await prisma.companyInterest.create({ data: { companyId: typed.id, menteeId: mentee.id, scopeKey: `legacy:${typed.id}:${mentee.id}`, status: 'INTERESTED' } });
    // The same channel on both, another one on the absorbed company only.
    for (const [companyId, channel] of [[fed.id, 'amazon'], [typed.id, 'amazon'], [typed.id, 'ebay']]) {
      await prisma.companyChannel.create({ data: { orgId: org.id, companyId, channel } });
    }
    // The feed's record may be written to, the typed-in one objected.
    await prisma.contactPermission.create({ data: { orgId: org.id, companyId: fed.id, channel: 'EMAIL', basis: 'DOI_CONFIRMED', source: 'DOI_LINK', address: 'eva@nordlicht.test', confirmedAt: new Date() } });
    await prisma.contactPermission.create({ data: { orgId: org.id, companyId: typed.id, channel: 'EMAIL', basis: 'NONE', source: 'DOI_LINK', address: 'jan@nordlicht.test', revokedAt: new Date(), revokedVia: 'LINK' } });

    await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');
    await page.goto('/admin/duplicates?tab=companies');
    const card = page.getByTestId('duplicate-pair');
    await expect(card).toHaveCount(1); // not the other tenant's namesake

    await card.getByTestId('duplicate-dismiss').click();
    await expect(card).toHaveCount(0);
    await page.getByTestId('duplicates-toggle-dismissed').click();
    await expect(card).toHaveCount(1);
    await card.getByTestId('duplicate-dismiss').click();
    await expect(card).toHaveCount(0);
    await page.getByTestId('duplicates-toggle-dismissed').click();
    await expect(card).toHaveCount(1);

    await card.getByRole('button').first().click();
    const form = page.getByTestId('merge-form');
    // The one the source system knows is suggested.
    await expect(form.locator('input[name^="keep-"]').nth(0)).toBeChecked();
    await expect(form.getByTestId('merge-moves-logins')).toBeVisible();
    await expect(form.getByTestId('merge-objected')).toBeVisible();
    await form.getByTestId('merge-field-industry').getByText('Wholesale').click();
    await form.getByTestId('merge-confirm-name').fill('Nordlicht Handel');
    await form.getByTestId('merge-admin-password').fill('wrong');
    await form.locator('button').first().click();
    await expect(form.getByTestId('merge-error')).toBeVisible();
    await form.getByTestId('merge-admin-password').fill(ADMIN_PASSWORD);
    await form.locator('button').first().click();
    await expect(page.getByTestId('toast-stack')).toContainText(/merged/i);

    expect(await prisma.company.findUnique({ where: { id: typed.id } })).toBeNull();
    const kept = await prisma.company.findUniqueOrThrow({
      where: { id: fed.id },
      include: { contacts: true, channels: true, accountNotes: true, contactPermissions: true, memberships: true, interests: true },
    });
    expect(kept).toMatchObject({ name: 'Nordlicht Handel GmbH', vatId: `DE${stamp}`, slug: 'nordlicht', industry: 'Wholesale', contactEmail: 'eva@nordlicht.test', createdBySource: null });
    expect(kept.contacts).toMatchObject([{ name: 'Jan Kaya', email: 'jan@nordlicht.test' }]);
    expect(kept.channels.map((c) => c.channel).sort()).toEqual(['amazon', 'ebay']);
    expect(kept.accountNotes).toHaveLength(1);
    expect(kept.memberships).toMatchObject([{ userId: login.id, seatRole: 'OWNER' }]);
    expect(kept.interests).toMatchObject([{ scopeKey: `legacy:${fed.id}:${mentee.id}` }]);
    expect(kept.contactPermissions).toMatchObject([{ basis: 'NONE', revokedVia: 'LINK' }]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: login.id } })).companyId).toBe(fed.id);
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).companyId).toBe(fed.id);
    // The lead stays about Jan, who is no longer a primary contact (#4273).
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).contactId).toBe(kept.contacts[0].id);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'COMPANY_MERGE', targetId: fed.id } });
    expect(audit.detail).toContain('DOI_CONFIRMED');
    expect(audit.detail).not.toContain('eva@nordlicht.test');

    // Refusals: another tenant's company, two known identities, an unchecked self-signup.
    const merge = (duplicateId: string, confirmName: string) =>
      page.request.post('/api/admin/duplicates/companies/merge', { data: { primaryId: fed.id, duplicateId, confirmName, adminPassword: ADMIN_PASSWORD } });
    expect((await merge(foreign.id, foreign.name)).status()).toBe(404);
    expect((await page.request.get(`/api/admin/duplicates/companies/preview?a=${fed.id}&b=${foreign.id}`)).status()).toBe(404);
    expect((await page.request.post('/api/admin/duplicates/dismiss', { data: { kind: 'COMPANY', aId: fed.id, bId: foreign.id } })).status()).toBe(404);
    const elsewhere = await prisma.company.create({ data: { orgId: org.id, name: 'Nordlicht Nord', vatId: `AT${stamp}` } });
    expect(await (await merge(elsewhere.id, elsewhere.name)).json()).toMatchObject({ error: 'different_companies' });
    const pending = await prisma.company.create({ data: { orgId: org.id, name: 'Nordlicht Neu', verificationStatus: 'PENDING' } });
    expect(await (await merge(pending.id, pending.name)).json()).toMatchObject({ error: 'verification_differs' });
  } finally {
    await prisma.company.deleteMany({ where: { orgId: { in: [org.id, other.id] } } });
    for (const email of [...seededEmails]) if (email.includes('companymerge')) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } }).catch(() => {});
  }
});

test('scan page lists the pair and typed-name gate blocks a wrong name', async ({ page }) => {
  const admin = await seedUser(trackEmail('dupscan-admin'), ADMIN_PASSWORD, 'ADMIN', 'DupScan Admin');
  adminIds.push(admin.id);
  const menteeA = await seedUser(trackEmail('dupscan-a'), 'MenteePass123!', 'MENTEE', 'Öykü Demir');
  const menteeB = await seedUser(trackEmail('dupscan-b'), 'MenteePass123!', 'MENTEE', 'Oyku Demir');
  await prisma.user.update({ where: { id: menteeA.id }, data: { university: 'Ege Üniversitesi' } });
  await prisma.user.update({ where: { id: menteeB.id }, data: { university: 'Ege Universitesi' } });

  await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');
  await page.goto('/admin/duplicates');

  // Other specs may seed their own look-alike mentees into the shared scan —
  // scope to the card that carries OUR pair.
  const card = page.getByTestId('duplicate-pair').filter({ hasText: 'Öykü Demir' }).filter({ hasText: 'Oyku Demir' });
  // The page draws 25 pairs at a time, strongest first (#1436); in a shared
  // database ours may sit further down, behind "Show more".
  await expect(page.getByTestId('duplicates-showing')).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < 10 && !(await card.isVisible()); i++) {
    const more = page.getByTestId('duplicates-show-more');
    if (!(await more.isVisible())) break;
    await more.click();
  }
  await expect(card).toBeVisible({ timeout: 15_000 });

  await card.getByRole('button', { name: 'Compare & merge' }).click();
  await expect(card.getByTestId('merge-form')).toBeVisible();

  // A wrong typed name keeps the destructive button disabled even with a
  // password filled in — the misclick guard, exercised without merging.
  await card.getByTestId('merge-confirm-name').fill('Someone Else Entirely');
  await card.getByTestId('merge-admin-password').fill(ADMIN_PASSWORD);
  await expect(card.getByRole('button', { name: 'Merge permanently' })).toBeDisabled();

  // Nothing was merged: both records still exist.
  expect(await prisma.user.findUnique({ where: { id: menteeA.id } })).not.toBeNull();
  expect(await prisma.user.findUnique({ where: { id: menteeB.id } })).not.toBeNull();
});

test('mentor create pre-flight returns 409 possible_duplicate and confirmDuplicate overrides', async ({ page }) => {
  const mentor = await seedUser(trackEmail('duppre-mentor'), MENTOR_PASSWORD, 'MENTOR', 'DupPre Mentor');
  const existing = await seedUser(trackEmail('duppre-existing'), 'MenteePass123!', 'MENTEE', 'Şeyma Kaya');
  await prisma.user.update({ where: { id: existing.id }, data: { university: 'Boğaziçi Üniversitesi' } });

  await signIn(page, mentor.email, MENTOR_PASSWORD, '/mentor');

  // ASCII spelling of the same name + university → the pre-flight must warn,
  // not create.
  const payload = { fullName: 'Seyma Kaya', university: 'Bogazici Universitesi' };
  const blocked = await page.request.post('/api/mentor/mentees', { data: payload });
  expect(blocked.status()).toBe(409);
  const blockedBody = await blocked.json();
  expect(blockedBody.error).toBe('possible_duplicate');
  expect(
    (blockedBody.possibleDuplicates as { id: string }[]).some((m) => m.id === existing.id),
  ).toBeTruthy();

  // "Create anyway": the explicit override goes through.
  const confirmed = await page.request.post('/api/mentor/mentees', {
    data: { ...payload, confirmDuplicate: true },
  });
  expect(confirmed.status(), await confirmed.text()).toBe(201);
  const created = await confirmed.json();
  expect(created.menteeId).toBeTruthy();
  createdMenteeIds.push(created.menteeId);
});

// #1436: the scan can return up to 200 pairs, and drawing them all made a page
// 54 000 px tall. It now draws 25, strongest first, and "Show more" adds 25.
test('the scan page draws 25 pairs at a time (#1436)', async ({ page }) => {
  const admin = await seedUser(trackEmail('dupscan-page-admin'), ADMIN_PASSWORD, 'ADMIN', 'DupPage Admin');
  adminIds.push(admin.id);
  // 30 look-alike pairs: each pair shares a phone, which alone qualifies.
  for (let k = 0; k < 30; k++) {
    const phone = `0555 77${String(k).padStart(5, '0')}`;
    for (const side of ['a', 'b']) {
      const m = await seedUser(trackEmail(`dupscan-page-${k}-${side}`), 'MenteePass123!', 'MENTEE', `Paged ${side} ${k}`);
      await prisma.user.update({ where: { id: m.id }, data: { phone } });
    }
  }

  await signIn(page, admin.email, ADMIN_PASSWORD, '/admin');
  await page.goto('/admin/duplicates');
  await expect(page.getByTestId('duplicates-showing')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('duplicate-pair')).toHaveCount(25);
  await page.getByTestId('duplicates-show-more').click();
  await expect.poll(() => page.getByTestId('duplicate-pair').count()).toBeGreaterThan(25);
});
