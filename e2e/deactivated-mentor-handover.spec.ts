import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { chooseOption, expectChosen } from './helpers/searchSelect';

// Switching off a mentor who still looks after people (#4795): the admin is told
// first, the archived account says how many wait, and its link opens exactly those
// people, where they can be given to somebody else.
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a mentor with active mentees is deactivated knowingly and their people are handed over', async ({ page }) => {
  const emails = ['ho-admin', 'ho-old', 'ho-new', 'ho-a', 'ho-done', 'ho-gone'].map((p) => uniqueEmail(p));
  const [adminEmail, oldEmail, newEmail, aEmail, doneEmail, goneEmail] = emails;
  const stamp = Date.now();
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Handover Admin');
  const old = await seedUser(oldEmail, 'MentorPass123!', 'MENTOR', `Leaving Mentor ${stamp}`);
  const next = await seedUser(newEmail, 'MentorPass123!', 'MENTOR', `Staying Mentor ${stamp}`);
  const mentee = await seedUser(aEmail, 'x', 'MENTEE', `Waiting Mentee ${stamp}`);
  const done = await seedUser(doneEmail, 'x', 'MENTEE', `Finished Mentee ${stamp}`);
  const gone = await seedUser(goneEmail, 'x', 'MENTEE', `Archived Mentee ${stamp}`);
  await prisma.user.update({ where: { id: gone.id }, data: { isActive: false } });
  const orgId = old.orgId;
  await prisma.mentorshipRelation.create({ data: { orgId, mentorId: old.id, menteeId: mentee.id } });
  await prisma.mentorshipRelation.create({ data: { orgId, mentorId: old.id, menteeId: done.id, status: 'COMPLETED' } });
  await prisma.mentorshipRelation.create({ data: { orgId, mentorId: old.id, menteeId: gone.id } });

  try {
    await signInAsFreshUser(page, adminEmail, 'AdminPass123!', '/admin');

    // The mentor list counts live pairs, not the finished one.
    await page.goto(`/admin/mentors?search=${encodeURIComponent(old.fullName)}`);
    await expect(page.getByText(/^2 mentee/i)).toBeVisible();

    // Cancel changes nothing.
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog).toContainText('still has active mentees: 1');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await prisma.user.findUnique({ where: { id: old.id } }))!.isActive).toBe(true);

    // The same question on the account list; this time the answer is yes.
    await page.goto(`/admin/users?search=${encodeURIComponent(old.fullName)}`);
    await page.getByTestId(`user-actions-${old.id}`).click();
    await page.getByTestId(`user-row-${old.id}`).getByRole('button', { name: 'Deactivate' }).click();
    await dialog.getByRole('button', { name: 'Deactivate' }).click();
    await expect.poll(async () => (await prisma.user.findUnique({ where: { id: old.id } }))!.isActive).toBe(false);

    // Archived: the row says who waits, and the link opens exactly them.
    await page.goto(`/admin/users?view=ARCHIVED&search=${encodeURIComponent(old.fullName)}`);
    const link = page.getByTestId(`handover-${old.id}`);
    await expect(link).toHaveText('Active mentees to hand over: 1');
    await link.click();
    await page.waitForURL((u) => u.pathname === '/admin/candidates' && u.searchParams.get('owner') === old.id);
    await expect(page.getByTestId(`candidate-card-${mentee.id}`)).toBeVisible();
    await expect(page.getByTestId(`candidate-card-${done.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`candidate-card-${gone.id}`)).toHaveCount(0);
    // A deactivated mentor is in no picker, yet the filter names them.
    await expectChosen(page, 'candidates-owner-filter', { value: old.id, label: old.fullName });

    await page.getByTestId(`candidate-card-${mentee.id}`).getByRole('checkbox').check();
    await chooseOption(page, 'bulk-owner-select', { value: next.id, label: next.fullName });
    await page.getByTestId('bulk-assign-owner').click();
    await expect(page.getByTestId('bulk-tag-note')).toContainText('1 reassigned');
    await expect(page.getByTestId(`candidate-card-${mentee.id}`)).toHaveCount(0);
    const live = await prisma.mentorshipRelation.findMany({ where: { menteeId: mentee.id, status: 'ACTIVE' } });
    expect(live.map((r) => r.mentorId)).toEqual([next.id]);
  } finally {
    for (const email of emails) await cleanupByEmail(email);
  }
});

test('a mentor who still has mentees is neither deleted nor turned into a mentee until they are handed over (#4806)', async ({ page }) => {
  const emails = ['hd-admin', 'hd-old', 'hd-new', 'hd-a'].map((p) => uniqueEmail(p));
  const [adminEmail, oldEmail, newEmail, aEmail] = emails;
  const stamp = Date.now();
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Delete Admin');
  const old = await seedUser(oldEmail, 'MentorPass123!', 'MENTOR', `Deleted Mentor ${stamp}`);
  const next = await seedUser(newEmail, 'MentorPass123!', 'MENTOR', `Next Mentor ${stamp}`);
  const mentee = await seedUser(aEmail, 'x', 'MENTEE', `Kept Mentee ${stamp}`);
  const relation = await prisma.mentorshipRelation.create({ data: { orgId: old.orgId, mentorId: old.id, menteeId: mentee.id } });

  try {
    await signInAsFreshUser(page, adminEmail, 'AdminPass123!', '/admin');

    const converted = await page.request.patch(`/api/users/${old.id}`, { data: { role: 'MENTEE' } });
    expect(converted.status()).toBe(409);
    expect(await converted.json()).toMatchObject({ code: 'active_mentees', activeMentees: 1 });
    expect((await prisma.user.findUnique({ where: { id: old.id } }))!.role).toBe('MENTOR');

    await page.goto(`/admin/users?search=${encodeURIComponent(old.fullName)}`);
    await page.getByTestId(`user-actions-${old.id}`).click();
    await page.getByTestId(`erase-user-${old.id}`).click();
    await page.getByRole('button', { name: /^Delete permanently$/i }).click();
    await expect(page.getByTestId('erasure-form')).toContainText('finished mentorship records');
    await page.getByTestId('erasure-confirm-name').fill(old.fullName);
    await page.getByTestId('erasure-admin-password').fill('AdminPass123!');
    await page.getByRole('button', { name: /^Yes, delete permanently$/i }).click();
    await expect(page.getByTestId('erasure-error')).toContainText('Hand over');
    await expect(page.getByTestId(`handover-first-${old.id}`)).toHaveAttribute('href', `/admin/candidates?owner=${old.id}`);
    expect(await prisma.mentorshipRelation.count({ where: { id: relation.id } })).toBe(1);

    const moved = await page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: [mentee.id], action: 'assignOwner', ownerId: next.id } });
    expect(moved.ok()).toBeTruthy();
    await page.getByRole('button', { name: /^Yes, delete permanently$/i }).click();
    await expect.poll(() => prisma.user.findUnique({ where: { id: old.id } })).toBeNull();
    const live = await prisma.mentorshipRelation.findMany({ where: { menteeId: mentee.id, status: 'ACTIVE' } });
    expect(live.map((r) => r.mentorId)).toEqual([next.id]);
  } finally {
    for (const email of emails) await cleanupByEmail(email);
  }
});

test('everything else that stays with an account is named before it is switched off', async ({ page }) => {
  const stamp = Date.now();
  const [adminEmail, staffEmail, idleEmail] = ['lo-admin', 'lo-staff', 'lo-idle'].map((p) => uniqueEmail(p));
  const org = await prisma.organization.create({ data: { name: `LO ${stamp}`, slug: `lo-${stamp}` } });
  const orgId = org.id;
  try {
    await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Leftover Admin', orgId);
    const staff = await seedUser(staffEmail, 'x', 'MENTOR', 'Busy Mentor', orgId);
    const idle = await seedUser(idleEmail, 'x', 'MENTOR', 'Idle Mentor', orgId);
    const day = 86_400_000;
    await prisma.project.create({ data: { orgId, name: 'Kept project', ownerType: 'MENTOR', ownerUserId: staff.id } });
    await prisma.programEvent.createMany({
      data: [1, 2, -3].map((d) => ({ orgId, title: `Session ${d}`, startsAt: new Date(Date.now() + d * day), durationMinutes: 60, hostId: staff.id, createdById: staff.id, timeZone: 'Europe/Berlin' })),
    });
    await signInAsFreshUser(page, adminEmail, 'AdminPass123!', '/admin');

    await page.goto('/admin/mentors?search=Busy');
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    const left = page.getByTestId('deactivate-open-work');
    await expect(left).toContainText('Busy Mentor still has open work');
    await expect(left).toContainText('Upcoming group sessions: 2');
    await expect(left).toContainText('Projects: 1');
    await expect(left).not.toContainText('Open roles');
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect.poll(async () => (await prisma.user.findUnique({ where: { id: staff.id } }))!.isActive).toBe(false);

    // Afterwards the archived account lists it by name, each with its page.
    await page.goto('/admin/users?view=ARCHIVED&search=Busy');
    const rest = page.getByTestId(`leftovers-${staff.id}`);
    await rest.locator('summary').click();
    await expect(rest.getByRole('link', { name: 'Kept project' })).toHaveAttribute('href', /^\/projects\//);
    await expect(rest.getByRole('link', { name: /^Session [12]$/ })).toHaveCount(2);
    await expect(rest.getByRole('link', { name: 'Session -3' })).toHaveCount(0);

    // Nothing stays behind: still one click.
    await page.goto('/admin/mentors?search=Idle');
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect.poll(async () => (await prisma.user.findUnique({ where: { id: idle.id } }))!.isActive).toBe(false);
  } finally {
    await prisma.programEvent.deleteMany({ where: { orgId } });
    await prisma.project.deleteMany({ where: { orgId } });
    for (const email of [adminEmail, staffEmail, idleEmail]) await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  }
});
