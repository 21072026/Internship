import { test, expect, type Page } from '@playwright/test';
import { cleanupMenteeWithRelation, prisma, seedMenteeWithRelation, type SeededRelation } from './helpers/db';
import { signInAndSettle, signInViaApi, gotoSettled } from './helpers/auth';

// An open thread and the things that happen to it (#4204): a hidden tab, a
// refresh that fails, a slow send, a message arriving while someone reads back.

const PASSWORD = 'ThreadHold123!';
let pair: SeededRelation;
let conversationId = '';

test.beforeAll(async () => {
  pair = await seedMenteeWithRelation('thread-hold', PASSWORD);
  const conversation = await prisma.conversation.create({
    data: {
      type: 'DIRECT',
      directKey: [pair.mentorId, pair.menteeId].sort().join('|'),
      participants: { create: [{ userId: pair.mentorId }, { userId: pair.menteeId }] },
    },
  });
  conversationId = conversation.id;
  const t0 = Date.now() - 3600_000;
  await prisma.message.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      conversationId,
      senderId: i % 2 ? pair.mentorId : pair.menteeId,
      body: `Earlier message ${String(i).padStart(2, '0')}`,
      createdAt: new Date(t0 + i * 60_000),
      readAt: new Date(),
    })),
  });
});

test.afterAll(async () => {
  await prisma.message.deleteMany({ where: { conversationId } });
  await prisma.conversation.deleteMany({ where: { id: conversationId } });
  await cleanupMenteeWithRelation(pair);
  await prisma.$disconnect();
});

const threadRead = (url: URL) => url.pathname === '/api/messages' && url.searchParams.has('conversationId');
const arrives = (body: string) =>
  prisma.message.create({ data: { conversationId, senderId: pair.mentorId, body }, select: { id: true } });
const readAt = async (id: string) => (await prisma.message.findUniqueOrThrow({ where: { id }, select: { readAt: true } })).readAt;

/** What the browser does when a tab goes to the background or comes back. */
async function setVisibility(page: Page, state: 'hidden' | 'visible') {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

/** A focus event makes the live client ask every open screen to refetch. */
const nudge = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

async function openThread(page: Page) {
  await signInAndSettle(page, pair.menteeEmail, PASSWORD, '/portal');
  await gotoSettled(page, `/messages/c/${conversationId}`);
  await expect(page.getByTestId('thread-messages')).toContainText('Earlier message 29');
}

test('a hidden tab does not read a message; coming back does', async ({ page, playwright }) => {
  await openThread(page);
  await setVisibility(page, 'hidden');

  // Posted through the real endpoint, so the live signal reaches the hidden tab.
  const mentor = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  expect((await signInViaApi(mentor, pair.mentorEmail, PASSWORD)).ok).toBe(true);
  let reads = 0;
  page.on('request', (req) => { if (req.method() === 'GET' && threadRead(new URL(req.url()))) reads += 1; });
  const posted = await mentor.post('/api/messages', { data: { conversationId, body: 'While you were away' } });
  expect(posted.status()).toBe(201);
  await mentor.dispose();
  const row = await prisma.message.findFirstOrThrow({ where: { conversationId, body: 'While you were away' }, select: { id: true } });
  await page.waitForTimeout(2_000);
  expect(reads).toBe(0);
  expect(await readAt(row.id)).toBeNull();

  await setVisibility(page, 'visible');
  await expect(page.getByTestId('thread-messages')).toContainText('While you were away');
  await expect.poll(() => readAt(row.id)).not.toBeNull();
});

test('a failed refresh leaves the thread as it is; a thread that never opened offers a retry', async ({ page }) => {
  await openThread(page);
  await page.route(threadRead, (route) => route.fulfill({ status: 500, json: { error: 'x' } }));
  const failed = page.waitForResponse((r) => threadRead(new URL(r.url())) && r.status() === 500);
  await nudge(page);
  await failed;
  await page.waitForTimeout(300);
  await expect(page.getByTestId('thread-messages')).toContainText('Earlier message 29');
  await expect(page.getByTestId('message-input')).toBeVisible();

  await page.unroute(threadRead);
  await page.route(threadRead, (route) => route.abort());
  await gotoSettled(page, `/messages/c/${conversationId}`);
  await expect(page.getByTestId('thread-load-error')).toBeVisible();
  await expect(page.getByTestId('message-input')).toHaveCount(0);
  // Reads answer again from the click on. Not a moment earlier: the live client
  // refetches on its own, and a thread that recovers by itself has no button left.
  await page.evaluate(() => document.addEventListener('click', () => { document.documentElement.dataset.retried = '1'; }, { capture: true, once: true }));
  await page.route(threadRead, async (route) =>
    (await page.evaluate(() => document.documentElement.dataset.retried)) ? route.continue() : route.abort());
  await page.getByTestId('thread-load-error-retry').click();
  await expect(page.getByTestId('thread-messages')).toContainText('Earlier message 29');
});

test('text typed while a message is on its way stays in the box', async ({ page }) => {
  await openThread(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/messages', async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  const box = page.getByTestId('message-input');
  await box.fill('First thought');
  await page.getByTestId('message-send').click();
  await box.press('End');
  await box.pressSequentially(' and a second one');
  release();
  await expect(box).toHaveValue('and a second one');
  await expect(page.getByTestId('thread-messages')).toContainText('First thought');
  expect(await prisma.message.count({ where: { conversationId, body: 'First thought' } })).toBe(1);
});

test('reading back is not interrupted by a new message; a button leads to it', async ({ page }) => {
  await openThread(page);
  const scroller = page.getByTestId('thread-messages');
  // Let the opening scroll finish, then read back.
  await expect.poll(() => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(5);
  await scroller.evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(200);

  await arrives('Fresh from the other side');
  await nudge(page);
  const button = page.getByTestId('thread-new-below');
  await expect(button).toBeVisible();
  expect(await scroller.evaluate((el) => el.scrollTop)).toBeLessThan(50);
  await button.click();
  await expect(page.getByText('Fresh from the other side')).toBeInViewport();
  await expect(button).toHaveCount(0);

  // At the end of the thread the next one simply appears.
  await arrives('And one more');
  await nudge(page);
  await expect(page.getByText('And one more')).toBeInViewport();
  await expect(button).toHaveCount(0);
});

test('a file the thread cannot take is refused when it is picked, by name, and a removed one can be picked again (#4224)', async ({ page }) => {
  await openThread(page);
  const input = page.getByTestId('message-attachment-input');
  const pdf = { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 notes') };
  await input.setInputFiles([pdf, { name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }]);
  await expect(page.getByTestId('thread-error')).toContainText('huge.pdf');
  await expect(page.getByTestId('thread-error')).toContainText('10 MB');
  await expect(page.getByTestId('pending-attachments')).toContainText('notes.pdf');
  await expect(page.getByTestId('pending-attachment-remove')).toHaveCount(1);

  await page.getByTestId('pending-attachment-remove').click();
  await expect(page.getByTestId('pending-attachments')).toHaveCount(0);
  expect(await input.evaluate((el: HTMLInputElement) => el.value)).toBe('');
  await input.setInputFiles(pdf);
  await expect(page.getByTestId('pending-attachments')).toContainText('notes.pdf');
  await expect(page.getByTestId('thread-error')).toHaveCount(0);
});

test('older messages that do not load say so (#4224)', async ({ page }) => {
  const old = Date.now() - 7 * 24 * 3600_000;
  await prisma.message.createMany({
    data: Array.from({ length: 40 }, (_, i) => ({ conversationId, senderId: pair.mentorId, body: `Old ${i}`, createdAt: new Date(old + i * 1000), readAt: new Date() })),
  });
  await openThread(page);
  await page.route((url) => threadRead(url) && url.searchParams.has('before'), (route) => route.abort());
  await page.getByTestId('thread-load-older').click();
  await expect(page.getByTestId('thread-error')).toContainText('No connection');
  await expect(page.getByTestId('thread-messages')).toContainText('Earlier message 29');
});
