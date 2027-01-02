import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, signInAsFreshUser, gotoSettled } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #1162: a published announcement used to be permanent — POST was the resource's
// only verb, so a typo lived forever and a superseded broadcast stayed on
// everyone's screen. Editing and deleting now reach the copy that was already
// delivered, via Notification.announcementId.
test('an admin can correct a published announcement, and the correction reaches the bell', async ({ page }) => {
  const adminEmail = uniqueEmail('annedit-admin');
  const menteeEmail = uniqueEmail('annedit-mentee');
  const stamp = Date.now().toString(36);
  const original = `Typo anouncement ${stamp}`;
  const corrected = `Fixed announcement ${stamp}`;
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Ann Edit Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Ann Edit Mentee');

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    const posted = await page.request.post('/api/admin/announcements', { data: { text: original } });
    expect(posted.ok()).toBeTruthy();

    const record = await prisma.announcement.findFirstOrThrow({ where: { text: original } });

    // The broadcast tagged its notifications with the announcement id — that is
    // what makes the edit below reach them.
    const before = await prisma.notification.findFirst({
      where: { userId: mentee.id, announcementId: record.id },
    });
    expect(before?.text).toBe(original);

    await gotoSettled(page, '/admin/announcements');
    await page.getByTestId(`announcement-edit-${record.id}`).click();
    await page.getByTestId('announcement-edit-text').fill(corrected);
    const patchDone = page.waitForResponse(
      (r) => r.url().includes(`/api/admin/announcements/${record.id}`) && r.request().method() === 'PATCH'
    );
    await page.getByTestId('announcement-edit-save').click();
    await patchDone;

    await expect(page.getByText(corrected)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(original)).toHaveCount(0);

    // The row already sitting in the mentee's bell is rewritten, not duplicated.
    const after = await prisma.notification.findMany({
      where: { userId: mentee.id, announcementId: record.id },
    });
    expect(after).toHaveLength(1);
    expect(after[0].text).toBe(corrected);
  } finally {
    await prisma.announcement.deleteMany({ where: { text: { in: [original, corrected] } } });
    await cleanupByEmail(adminEmail);
    await cleanupByEmail(menteeEmail);
  }
});

test('deleting an announcement takes its notifications with it', async ({ page }) => {
  const adminEmail = uniqueEmail('anndel-admin');
  const menteeEmail = uniqueEmail('anndel-mentee');
  const text = `Delete me ${Date.now().toString(36)}`;
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Ann Del Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Ann Del Mentee');

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    expect((await page.request.post('/api/admin/announcements', { data: { text } })).ok()).toBeTruthy();
    const record = await prisma.announcement.findFirstOrThrow({ where: { text } });
    expect(
      await prisma.notification.count({ where: { userId: mentee.id, announcementId: record.id } })
    ).toBe(1);

    await gotoSettled(page, '/admin/announcements');
    await page.getByTestId(`announcement-delete-${record.id}`).click();
    const deleteDone = page.waitForResponse(
      (r) => r.url().includes(`/api/admin/announcements/${record.id}`) && r.request().method() === 'DELETE'
    );
    // The confirmation dialog is the gate — a broadcast is not silently removed.
    // Targeted by testid: every history row also has a "Delete" button.
    await page.getByTestId('confirm-dialog-confirm').click();
    await deleteDone;

    await expect(page.getByText(text)).toHaveCount(0);
    expect(await prisma.announcement.findUnique({ where: { id: record.id } })).toBeNull();
    // No orphan rows pointing at an announcement that no longer exists.
    expect(await prisma.notification.count({ where: { announcementId: record.id } })).toBe(0);
  } finally {
    await prisma.announcement.deleteMany({ where: { text } });
    await cleanupByEmail(adminEmail);
    await cleanupByEmail(menteeEmail);
  }
});

test('a non-admin cannot edit or delete an announcement', async ({ page }) => {
  const adminEmail = uniqueEmail('annauthz-admin');
  const menteeEmail = uniqueEmail('annauthz-mentee');
  const text = `Guarded announcement ${Date.now().toString(36)}`;
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Ann Authz Admin');
  await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Ann Authz Mentee');

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    expect((await page.request.post('/api/admin/announcements', { data: { text } })).ok()).toBeTruthy();
    const record = await prisma.announcement.findFirstOrThrow({ where: { text } });

    // Second sign-in on the same page: the admin session must be torn down with
    // the fresh-user guards or /auth/signin redirects away mid-fill (helpers/auth.ts).
    await signInAsFreshUser(page, menteeEmail, 'MenteePass123', '/portal');
    const patch = await page.request.patch(`/api/admin/announcements/${record.id}`, {
      data: { text: 'hijacked' },
    });
    expect(patch.status()).toBe(403);
    const del = await page.request.delete(`/api/admin/announcements/${record.id}`);
    expect(del.status()).toBe(403);

    // Untouched.
    const still = await prisma.announcement.findUnique({ where: { id: record.id } });
    expect(still?.text).toBe(text);
  } finally {
    await prisma.announcement.deleteMany({ where: { text } });
    await cleanupByEmail(adminEmail);
    await cleanupByEmail(menteeEmail);
  }
});

test('a scheduled announcement is moved without cancelling it, and a time that has passed is refused', async ({ page }) => {
  const adminEmail = uniqueEmail('annmove-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Ann Move Admin');
  const text = `Moved announcement ${Date.now().toString(36)}`;
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    // A wrong month in the picker used to send to everybody at once.
    const past = await page.request.post('/api/admin/announcements', { data: { text, scheduledAt: day(-30) } });
    expect(past.status()).toBe(400);
    expect((await past.json()).code).toBe('schedule_in_past');
    expect(await prisma.announcement.count({ where: { text } })).toBe(0);

    expect((await page.request.post('/api/admin/announcements', { data: { text, audience: { roles: ['MENTEE'] }, scheduledAt: day(2) } })).status()).toBe(201);
    const { id } = await prisma.announcement.findFirstOrThrow({ where: { text } });
    await gotoSettled(page, '/admin/announcements');
    await page.getByTestId(`announcement-edit-${id}`).click();
    const target = `${day(6).slice(0, 10)}T09:30`;
    await page.getByTestId('announcement-edit-at').fill(target);
    const patched = page.waitForResponse((r) => r.url().includes(`/api/admin/announcements/${id}`) && r.request().method() === 'PATCH');
    await page.getByTestId('announcement-edit-save').click();
    expect((await patched).status()).toBe(200);
    const want = await page.evaluate((v) => new Date(v).toISOString(), target);
    const row = await prisma.announcement.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('SCHEDULED');
    expect(row.scheduledAt!.toISOString()).toBe(want);
    expect(await prisma.job.count({ where: { idempotencyKey: `announcement:${id}:${Date.parse(want)}` } })).toBe(1);

    // Out already: refused whole, the text included.
    await prisma.announcement.update({ where: { id }, data: { status: 'SENT' } });
    const late = await page.request.patch(`/api/admin/announcements/${id}`, { data: { text: `${text} late`, scheduledAt: day(8) } });
    expect(late.status()).toBe(409);
    expect((await prisma.announcement.findUniqueOrThrow({ where: { id } })).text).toBe(text);
  } finally {
    const rows = await prisma.announcement.findMany({ where: { text: { startsWith: text } }, select: { id: true } });
    for (const { id } of rows) await prisma.job.deleteMany({ where: { idempotencyKey: { startsWith: `announcement:${id}` } } });
    await prisma.announcement.deleteMany({ where: { text: { startsWith: text } } });
    await cleanupByEmail(adminEmail);
  }
});

// The planner sees what else goes out on the day they name.
test('planning a second send shows what is already planned for that day', async ({ page }) => {
  const adminEmail = uniqueEmail('annday-admin');
  const text = `Already planned ${Date.now().toString(36)}`;
  const admin = await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Ann Day Admin');
  // Within the year a plan may reach, and far enough that nothing sends it.
  const day = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000);
  day.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const local = (d: Date, hour: string) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hour}`;
  const other = new Date(day.getTime() + 3 * 24 * 60 * 60 * 1000);
  const record = await prisma.announcement.create({
    data: { text, sentById: admin.id, recipientCount: 0, orgId: admin.orgId, status: 'SCHEDULED', scheduledAt: day },
  });
  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/announcements');
    const note = page.getByTestId('planned-that-day');
    await page.getByTestId('announcement-schedule').fill(local(day, '16:30'));
    await expect(note).toContainText(text);
    await page.getByTestId('announcement-schedule').fill(local(other, '16:30'));
    await expect(note).not.toContainText(text);

    await gotoSettled(page, '/admin/email');
    await page.getByTestId('email-send-at').fill(local(day, '09:00'));
    await expect(page.getByTestId('planned-that-day')).toContainText(text);

    expect((await page.request.get('/api/admin/planned-sends?from=x&to=y')).status()).toBe(400);
  } finally {
    await prisma.announcement.deleteMany({ where: { id: record.id } });
    await cleanupByEmail(adminEmail);
  }
});
