import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { freshIp } from './helpers/rateLimit';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #594: the admin support queue at /admin/support — every ticket is visible,
// a reply moves the ticket to IN_PROGRESS and takes assignment, and status
// transitions notify the requester.
test('admin queue: reply takes assignment and IN_PROGRESS, close notifies the requester', async ({ browser }) => {
  const userEmail = uniqueEmail('supq-user');
  const adminEmail = uniqueEmail('supq-admin');
  const pw = 'SupportQueue123';
  const user = await seedUser(userEmail, pw, 'MENTEE', 'Queue User');
  const admin = await seedUser(adminEmail, pw, 'ADMIN', 'Queue Admin');

  const userCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  try {
    // The user opens a ticket.
    const userPage = await userCtx.newPage();
    await userPage.goto('/auth/signin');
    await userPage.fill('input[type="email"], input[name="email"]', userEmail);
    await userPage.fill('input[type="password"]', pw);
    await userPage.click('button[type="submit"]');
    await userPage.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
    // /api/support is 5 posts / 15 min per IP and the whole shard shares one
    // process — this queue test is not the brake's test, so it spends an
    // address of its own (#2159).
    const created = await userPage.request.post('/api/support', { data: { body: 'My internship dates look wrong.' }, headers: freshIp('admin-support open') });
    expect(created.status()).toBe(201);
    const { ticketId } = await created.json();

    // Admin signs in and sees the ticket in the queue UI.
    const adminPage = await adminCtx.newPage();
    await adminPage.goto('/auth/signin');
    await adminPage.fill('input[type="email"], input[name="email"]', adminEmail);
    await adminPage.fill('input[type="password"]', pw);
    await adminPage.click('button[type="submit"]');
    await adminPage.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // The notice leads to the ticket itself, opened.
    const notice = await prisma.notification.findFirst({ where: { userId: admin.id, type: { startsWith: 'support.new' }, link: { contains: ticketId } } });
    expect(notice?.link).toBe(`/admin/support?ticket=${ticketId}`);
    await adminPage.goto(notice!.link!);
    await expect(adminPage.getByTestId(`admin-ticket-${ticketId}`).getByTestId('admin-reply-input')).toBeVisible({ timeout: 10_000 });

    await adminPage.goto('/admin/support');
    await expect(adminPage.getByTestId('support-filters')).toBeVisible({ timeout: 10_000 });
    const row = adminPage.getByTestId(`admin-ticket-${ticketId}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await expect(row.getByText(userEmail)).toBeVisible();

    // Expand the ticket and reply from the UI.
    await row.locator('button').first().click();
    await expect(adminPage.getByTestId('admin-reply-input')).toBeVisible();
    await adminPage.getByTestId('admin-reply-input').fill('Thanks — we are checking the dates now.');
    await adminPage.getByTestId('admin-reply-send').click();
    await expect(row.getByText('checking the dates now', { exact: false })).toBeVisible({ timeout: 10_000 });

    // Reply side-effects: IN_PROGRESS, assigned to the replying admin,
    // requester message marked read, requester notified. Poll the DB rather
    // than asserting instantly — the reply bubble can render before the
    // request's follow-up writes are committed.
    await expect
      .poll(async () => (await prisma.supportTicket.findUnique({ where: { id: ticketId } }))?.status, { timeout: 10_000 })
      .toBe('IN_PROGRESS');
    expect((await prisma.supportTicket.findUnique({ where: { id: ticketId } }))!.assignedAdminId).toBe(admin.id);
    await expect
      .poll(() => prisma.supportMessage.count({ where: { ticketId, senderId: user.id, readAt: null } }), { timeout: 10_000 })
      .toBe(0);
    await expect
      .poll(() => prisma.notification.count({ where: { userId: user.id, type: 'support.replied' } }), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(1);
    // The answer is mailed too: whoever asked has usually left the page.
    await expect.poll(() => prisma.notificationDelivery.count({ where: { userId: user.id, eventKey: 'support.replied', channel: 'email' } })).toBe(1);

    // The user sees the admin reply in their pinned chat.
    const userView = await (await userPage.request.get('/api/support')).json();
    const mine = (userView.tickets as { id: string; messages: { body: string }[] }[]).find((tk) => tk.id === ticketId);
    expect(mine!.messages.some((m) => m.body.includes('checking the dates'))).toBe(true);

    // Close via API; requester is notified and closedAt is set.
    const closed = await adminPage.request.put('/api/admin/support', { data: { ticketId, status: 'CLOSED' } });
    expect(closed.ok()).toBeTruthy();
    const afterClose = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    expect(afterClose!.status).toBe('CLOSED');
    expect(afterClose!.closedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { userId: user.id, type: { startsWith: 'support.' } } })).toBeGreaterThanOrEqual(2);

    // The CLOSED filter shows it; a non-admin is rejected by the API.
    const filtered = await (await adminPage.request.get('/api/admin/support?status=CLOSED')).json();
    expect((filtered.tickets as { id: string }[]).some((tk) => tk.id === ticketId)).toBe(true);
    expect((await userPage.request.get('/api/admin/support')).status()).toBe(403);
  } finally {
    await userCtx.close();
    await adminCtx.close();
    await prisma.supportMessage.deleteMany({ where: { ticket: { requesterId: user.id } } });
    await prisma.supportTicket.deleteMany({ where: { requesterId: user.id } });
    await cleanupByEmail(userEmail);
    await cleanupByEmail(adminEmail);
  }
});

// #4914: two administrators work from the same queue, and one list is older.
test('a queue entry a colleague already took is not taken over by accident', async ({ page }) => {
  test.slow();
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Queue ${stamp}`, slug: `queue-${stamp}`, vertical: 'INTERNSHIP' } });
  const emails = ['me', 'colleague', 'asker'].map((k) => uniqueEmail(`queue-${k}`));
  const [me, colleague, asker] = await Promise.all([
    seedUser(emails[0], 'QueuePass123!', 'ADMIN', 'Queue Me'),
    seedUser(emails[1], 'QueuePass123!', 'ADMIN', 'Queue Colleague'),
    seedUser(emails[2], 'QueuePass123!', 'MENTEE', 'Queue Asker'),
  ]);
  await prisma.user.updateMany({ where: { id: { in: [me.id, colleague.id, asker.id] } }, data: { orgId: org.id } });
  const inquiry = await prisma.companyInquiry.create({ data: { orgId: org.id, companyName: `Queue Co ${stamp}`, contactName: 'Sam', email: `queue-${stamp}@e2e.local` } });
  const ticket = await prisma.supportTicket.create({ data: { requesterId: asker.id, subject: `Queue ticket ${stamp}`, messages: { create: { senderId: asker.id, body: 'Help' } } } });
  const SAID = 'A colleague already took care of this in the meantime.';
  try {
    await signInAsFreshUser(page, emails[0], 'QueuePass123!', '/admin');

    await page.goto('/admin/company-inquiries');
    const contacted = page.getByRole('button', { name: 'Mark as contacted' });
    await expect(contacted).toHaveCount(1);
    await prisma.companyInquiry.update({ where: { id: inquiry.id }, data: { status: 'CONTACTED', handledById: colleague.id, handledAt: new Date() } });
    await contacted.click();
    await expect(page.getByTestId('toast-stack')).toContainText(SAID);
    await expect(contacted).toHaveCount(0);
    expect((await prisma.companyInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).handledById).toBe(colleague.id);

    await page.goto('/admin/support');
    await page.getByRole('button', { name: new RegExp(`Queue ticket ${stamp}`) }).click();
    const assign = page.getByTestId('assign-me');
    await expect(assign).toBeVisible();
    await prisma.supportTicket.update({ where: { id: ticket.id }, data: { assignedAdminId: colleague.id } });
    await assign.click();
    await expect(page.getByText(SAID)).toBeVisible();
    expect((await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).assignedAdminId).toBe(colleague.id);
    // Seeing who has it, taking it over is a choice and works.
    await expect(page.getByText('Queue Colleague')).toBeVisible();
    await assign.click();
    await expect.poll(async () => (await prisma.supportTicket.findUniqueOrThrow({ where: { id: ticket.id } })).assignedAdminId).toBe(me.id);
  } finally {
    await prisma.supportMessage.deleteMany({ where: { ticketId: ticket.id } });
    await prisma.supportTicket.deleteMany({ where: { id: ticket.id } });
    await prisma.companyInquiry.deleteMany({ where: { orgId: org.id } });
    for (const email of emails) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('the queue is searched, and narrowed to my tickets or the ones nobody took', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Mine ${stamp}`, slug: `mine-${stamp}`, vertical: 'INTERNSHIP' } });
  const emails = ['me', 'colleague', 'asker'].map((k) => uniqueEmail(`mine-${k}`));
  const [me, colleague, asker] = await Promise.all([
    seedUser(emails[0], 'QueuePass123!', 'ADMIN', 'Mine Me', org.id),
    seedUser(emails[1], 'QueuePass123!', 'ADMIN', 'Mine Colleague', org.id),
    seedUser(emails[2], 'QueuePass123!', 'MENTEE', 'Mine Asker', org.id),
  ]);
  const ticket = (subject: string, body: string, assignedAdminId: string | null) =>
    prisma.supportTicket.create({ data: { requesterId: asker.id, subject, assignedAdminId, messages: { create: { senderId: asker.id, body } } } });
  const mine = await ticket('First question', 'The certificate is missing', me.id);
  const theirs = await ticket('Second question', 'Calendar is empty', colleague.id);
  const open = await ticket('Third question', 'Password mail never came', null);
  const saved = await prisma.messageTemplate.create({ data: { orgId: org.id, title: 'Please look in your spam folder first.' } });
  const row = (id: string) => page.getByTestId(`admin-ticket-${id}`);
  try {
    await signInAsFreshUser(page, emails[0], 'QueuePass123!', '/admin');
    await page.goto('/admin/support');
    await expect(row(theirs.id).getByTestId('ticket-owner')).toHaveText('Assigned to Mine Colleague');
    await expect(row(open.id).getByTestId('ticket-owner')).toHaveText('Unassigned');

    await page.getByTestId('support-owner-me').click();
    await expect(row(theirs.id)).toHaveCount(0);
    await expect(row(mine.id)).toBeVisible();
    await expect(page).toHaveURL(/owner=me/);

    await page.getByTestId('support-owner-none').click();
    await expect(row(mine.id)).toHaveCount(0);
    await expect(row(open.id)).toBeVisible();

    // A second click lifts it; the search reads what was written too.
    await page.getByTestId('support-owner-none').click();
    await page.getByTestId('support-search').fill('calendar');
    await expect(row(open.id)).toHaveCount(0);
    await expect(row(theirs.id)).toBeVisible();
    await page.getByTestId('support-search').fill('nothing like this');
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();

    // The saved replies of the message threads are at hand here too.
    await page.getByTestId('support-search').fill('');
    await row(open.id).getByRole('button', { name: /Third question/ }).click();
    await page.getByTestId('admin-reply-input').fill('Hello,');
    await page.getByTestId('canned-toggle').click();
    await page.getByTestId(`canned-template-${saved.id}`).click();
    await expect(page.getByTestId('admin-reply-input')).toHaveValue(`Hello,\n\n${saved.title}`);
    await expect.poll(async () => (await prisma.messageTemplate.findUniqueOrThrow({ where: { id: saved.id } })).useCount).toBe(1);
  } finally {
    await prisma.supportTicket.deleteMany({ where: { requesterId: asker.id } });
    for (const email of emails) await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
