import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { freshIp } from './helpers/rateLimit';
import { gotoSettled, signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #593: every user has a pinned "Support" conversation in the messages inbox.
// The first message opens a SupportTicket, further messages join the open
// ticket, and admins are notified. Driven via the authenticated API plus a
// UI pass over /messages and /messages/support.
test('support chat: first message opens a ticket, next one appends, admin is notified', async ({ browser }) => {
  const userEmail = uniqueEmail('sup-user');
  const adminEmail = uniqueEmail('sup-admin');
  const pw = 'SupportPass123';
  const user = await seedUser(userEmail, pw, 'MENTEE', 'Support User');
  const admin = await seedUser(adminEmail, 'x', 'ADMIN', 'Support Admin');

  // /api/support is limited to 5 posts / 15 min per IP and this test sends
  // seven — it is exercising the support channel, not the brake, so every
  // request spends an address of its own (#2159, see helpers/rateLimit.ts).
  // The context header covers what the browser itself sends (the sign-in POST,
  // the send-button fetch); the per-request ones cover the API calls below.
  const ctx = await browser.newContext({ extraHTTPHeaders: freshIp('support-chat ui') });
  try {
    const page = await ctx.newPage();
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', userEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    // The pinned Support entry is always present in the inbox.
    await page.goto('/messages');
    // /messages is wrapped in a loading.tsx Suspense boundary, whose streamed
    // content can briefly (and, per MessagesLiveRefresh, repeatedly) land a
    // second copy of the inbox at the end of <body> before React relocates it
    // into #main-content — the page never actually shows two. `.first()` picks
    // the real, in-place copy (it's first in document order) instead of
    // tripping strict mode on the transient one (#2241).
    const supportEntry = page.getByTestId('support-entry').first();
    await expect(supportEntry).toBeVisible({ timeout: 10_000 });
    await supportEntry.click();
    await page.waitForURL((u) => u.pathname === '/messages/support', { timeout: 10_000 });
    await expect(page.getByTestId('support-chat')).toBeVisible({ timeout: 10_000 });

    // First message opens a new ticket.
    const first = await page.request.post('/api/support', { data: { body: 'Hello, I need help with my CV upload.' }, headers: freshIp('support-chat first') });
    expect(first.status()).toBe(201);
    const firstJson = await first.json();
    expect(firstJson.isNew).toBe(true);

    // Second message joins the same (still open) ticket.
    const second = await page.request.post('/api/support', { data: { body: 'One more detail: it fails on PDF files.' }, headers: freshIp('support-chat second') });
    expect(second.status()).toBe(201);
    const secondJson = await second.json();
    expect(secondJson.isNew).toBe(false);
    expect(secondJson.ticketId).toBe(firstJson.ticketId);

    // GET returns the ticket with both messages in order.
    const listed = await (await page.request.get('/api/support')).json();
    const ticket = (listed.tickets as { id: string; status: string; messages: { body: string }[] }[])
      .find((tk) => tk.id === firstJson.ticketId);
    expect(ticket).toBeTruthy();
    expect(ticket!.status).toBe('OPEN');
    expect(ticket!.messages).toHaveLength(2);
    expect(ticket!.messages[0].body).toContain('CV upload');

    // The chat page renders the sent messages.
    await page.reload();
    await expect(page.getByTestId(`ticket-${firstJson.ticketId}`)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('it fails on PDF files', { exact: false })).toBeVisible();

    // Sending from the UI also lands in the same ticket.
    await page.getByTestId('support-input').fill('Sent from the chat box.');
    await page.getByTestId('support-send').click();
    await expect(page.getByText('Sent from the chat box.', { exact: false })).toBeVisible({ timeout: 10_000 });
    // Poll rather than reading once: the rendered message does not prove the
    // insert has committed, which made this intermittently fail at 2 of 3.
    await expect
      .poll(async () => prisma.supportMessage.count({ where: { ticketId: firstJson.ticketId } }), {
        timeout: 10_000,
      })
      .toBe(3);

    // Text is optional when at least one valid attachment is present.
    const attachmentOnly = await page.request.post('/api/support', {
      headers: freshIp('support-chat attachment-only'),
      multipart: {
        body: '',
        files: {
          name: 'details.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4 support details'),
        },
      },
    });
    expect(attachmentOnly.status()).toBe(201);

    // Text and attachments can still be sent together.
    const textAndAttachment = await page.request.post('/api/support', {
      headers: freshIp('support-chat text+attachment'),
      multipart: {
        body: 'Screenshot and details attached.',
        files: {
          name: 'screenshot.png',
          mimeType: 'image/png',
          buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        },
      },
    });
    expect(textAndAttachment.status()).toBe(201);

    // Only a truly empty submission is rejected.
    const empty = await page.request.post('/api/support', { data: { body: '   ' }, headers: freshIp('support-chat empty') });
    expect(empty.status()).toBe(400);

    // Admins were notified about the new ticket (named sender → support.new).
    expect(await prisma.notification.count({ where: { userId: admin.id, type: 'support.new' } })).toBeGreaterThanOrEqual(1);
    // Mailed for the opening only: four messages were sent by now.
    await expect.poll(() => prisma.notificationDelivery.count({ where: { userId: admin.id, eventKey: { startsWith: 'support.new' }, channel: 'email' } })).toBe(1);

    // A closed ticket means the next message opens a fresh one.
    await prisma.supportTicket.update({ where: { id: firstJson.ticketId }, data: { status: 'CLOSED', closedAt: new Date() } });
    const reopened = await page.request.post('/api/support', { data: { body: 'New question after closure.' }, headers: freshIp('support-chat reopen') });
    expect(reopened.status()).toBe(201);
    const reopenedJson = await reopened.json();
    expect(reopenedJson.isNew).toBe(true);
    expect(reopenedJson.ticketId).not.toBe(firstJson.ticketId);
  } finally {
    await ctx.close();
    await prisma.supportMessage.deleteMany({ where: { ticket: { requesterId: user.id } } });
    await prisma.supportTicket.deleteMany({ where: { requesterId: user.id } });
    await cleanupByEmail(userEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('a hidden tab does not read a support reply, a refresh does not move the reader, and a long ticket shows its newest message (#4224)', async ({ page }) => {
  const email = uniqueEmail('sup-hold');
  const adminEmail = uniqueEmail('sup-hold-admin');
  const pw = 'SupportPass123';
  const user = await seedUser(email, pw, 'MENTEE', 'Support Holder');
  const admin = await seedUser(adminEmail, 'x', 'ADMIN', 'Support Holder Admin');
  try {
    const t0 = Date.now() - 3 * 3600_000;
    const ticket = await prisma.supportTicket.create({ data: { requesterId: user.id, status: 'IN_PROGRESS', subject: 'Long one' } });
    await prisma.supportMessage.createMany({
      data: Array.from({ length: 110 }, (_, i) => ({ ticketId: ticket.id, senderId: i % 2 ? admin.id : user.id, body: `Line ${i}`, createdAt: new Date(t0 + i * 1000), readAt: new Date() })),
    });
    await signInAndSettle(page, email, pw, '/portal');
    await gotoSettled(page, '/messages/support');
    const list = page.getByTestId(`ticket-${ticket.id}`);
    await expect(list.getByText('Line 109', { exact: true })).toBeInViewport();
    await expect(list.getByText('Line 5', { exact: true })).toHaveCount(0);

    const nudge = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const isRead = (url: URL) => url.pathname === '/api/support';
    // Reading back: a refresh with the same messages leaves the place alone.
    await list.getByText('Line 40', { exact: true }).scrollIntoViewIfNeeded();
    const refreshed = page.waitForResponse((r) => isRead(new URL(r.url())));
    await nudge();
    await refreshed;
    await page.waitForTimeout(300);
    await expect(list.getByText('Line 40', { exact: true })).toBeInViewport();

    const visibility = (state: string) =>
      page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await visibility('hidden');
    const reply = await prisma.supportMessage.create({ data: { ticketId: ticket.id, senderId: admin.id, body: 'Here is the answer' } });
    const readAt = async () => (await prisma.supportMessage.findUniqueOrThrow({ where: { id: reply.id } })).readAt;
    await nudge();
    await page.waitForTimeout(1_000);
    expect(await readAt()).toBeNull();
    await visibility('visible');
    await expect(list.getByText('Here is the answer')).toBeInViewport();
    await expect.poll(readAt).not.toBeNull();
  } finally {
    await prisma.supportMessage.deleteMany({ where: { ticket: { requesterId: user.id } } });
    await prisma.supportTicket.deleteMany({ where: { requesterId: user.id } });
    await cleanupByEmail(email);
    await cleanupByEmail(adminEmail);
  }
});
