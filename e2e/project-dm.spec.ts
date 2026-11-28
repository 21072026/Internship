import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled } from './helpers/auth';

// Project-based direct messaging (#768/#769/#770): two mentees who share a
// project — and have no mentorship between them — can find each other in
// /messages and start a DM. Losing the shared project makes the thread
// read-only rather than hiding it.
//
// Deliberately NOT tagged @smoke: the PR gate stays small (see CLAUDE.md).

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function signIn(page: import('@playwright/test').Page, email: string, pw: string, home: string) {
  await gotoSettled(page, '/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"]', pw);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname.startsWith(home), { timeout: 20_000 });
}

test('project co-members can start a DM, and lose the composer when the project link goes away', async ({ page }) => {
  const aEmail = uniqueEmail('dmpeer-a');
  const bEmail = uniqueEmail('dmpeer-b');
  const ownerEmail = uniqueEmail('dmowner');
  const pw = 'DmPass123';
  const owner = await seedUser(ownerEmail, pw, 'MENTOR', 'DM Owner');
  const peerA = await seedUser(aEmail, pw, 'MENTEE', 'Peer Alpha');
  const peerB = await seedUser(bEmail, pw, 'MENTEE', 'Peer Bravo');

  const project = await prisma.project.create({
    data: { name: 'DM Shared Project', ownerType: 'MENTOR', ownerUserId: owner.id },
  });
  // Both peers are members — the only thing linking them (no mentorship).
  await prisma.projectMember.createMany({
    data: [
      { projectId: project.id, userId: peerA.id, role: 'MENTEE' },
      { projectId: project.id, userId: peerB.id, role: 'MENTEE' },
    ],
  });

  try {
    await signIn(page, aEmail, pw, '/portal');
    await gotoSettled(page, '/messages');

    // The co-member is offered as a "new chat" candidate.
    // Next's streaming SSR (loading.tsx wraps this route in a Suspense
    // boundary) can briefly — and, per the live-refresh listener above,
    // repeatedly — land a second copy of this button at the end of <body>
    // before relocating it into #main-content, so a bare getByTestId() can hit
    // a strict-mode violation more than once in a row. `.first()` sidesteps it:
    // in document order the real, in-place copy always comes before the
    // transient one appended to <body>, and the page never actually shows two.
    const toggle = page.getByTestId('new-chat-toggle').first();
    await toggle.click();
    const candidate = page.getByTestId('new-chat-candidate').filter({ hasText: 'Peer Bravo' });
    await expect(candidate).toBeVisible({ timeout: 10_000 });
    // Outside the sales surface the hint still speaks of projects, never of
    // sales colleagues (#4003) — checked in every locale this suite may run in.
    await expect(page.getByTestId('new-chat-hint').first()).not.toHaveText(/colleague|ekip arkada|Kolleg/i);
    await expect(page.getByTestId('new-chat-hint').first()).toHaveText(/proje/i);
    await candidate.click();

    // Landing on the conversation route means create-or-get succeeded.
    await page.waitForURL((u) => u.pathname.startsWith('/messages/c/'), { timeout: 20_000 });
    const conversationId = new URL(page.url()).pathname.split('/').pop()!;

    // Send a message through the shared thread UI.
    // Target test ids, not localized labels — the suite can run in any locale.
    await page.getByTestId('message-input').fill('Hello from the same project!');
    await page.getByTestId('message-send').click();
    await expect(page.getByText('Hello from the same project!')).toBeVisible({ timeout: 10_000 });

    // Stored against the conversation, not a mentorship relation.
    // Poll: the message being on screen does not guarantee the row is already
    // committed, and asserting immediately made this flaky in the scheduled run.
    await expect
      .poll(async () => prisma.message.count({ where: { conversationId } }), { timeout: 10_000 })
      .toBeGreaterThan(0);
    const stored = await prisma.message.findFirst({ where: { conversationId }, select: { relationId: true } });
    expect(stored).not.toBeNull();
    expect(stored!.relationId).toBeNull();

    // Back in the inbox the DM now appears as a thread. Same streaming
    // duplicate as the toggle above, and `.first()` for the same reason —
    // `toBeVisible()` alone can hit the ambiguity again on almost every retry.
    await gotoSettled(page, '/messages');
    await expect(page.locator('a[href^="/messages/c/"]').filter({ hasText: 'Peer Bravo' }).first()).toBeVisible({
      timeout: 10_000,
    });

    // Remove A from the project: history stays readable, the composer goes.
    await prisma.projectMember.deleteMany({ where: { projectId: project.id, userId: peerA.id } });
    await gotoSettled(page, `/messages/c/${conversationId}`);
    await expect(page.getByText('Hello from the same project!')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('thread-readonly')).toBeVisible();
    await expect(page.getByTestId('message-input')).toHaveCount(0);

    // And the server refuses a new message even if the client is bypassed.
    const res = await page.request.post('/api/messages', {
      data: { conversationId, body: 'should not land' },
    });
    expect(res.status()).toBe(403);
  } finally {
    await prisma.message.deleteMany({ where: { conversation: { participants: { some: { userId: peerA.id } } } } });
    await prisma.conversation.deleteMany({ where: { participants: { some: { userId: peerA.id } } } });
    await prisma.projectMember.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await cleanupByEmail(aEmail);
    await cleanupByEmail(bEmail);
    await cleanupByEmail(ownerEmail);
  }
});
