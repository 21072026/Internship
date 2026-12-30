import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled } from './helpers/auth';
import { makeUnsubscribeToken } from '../src/lib/unsubscribeToken';
import { makeUnsubscribeToken as makeNewsletterToken } from '../src/lib/newsletterTokens';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a user can opt out of individual email categories', async ({ page }) => {
  const email = uniqueEmail('np-user');
  await seedUser(email, 'UserPass123', 'MENTEE', 'NP User');

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    // Opt out of message emails only.
    const put = await page.request.put('/api/profile', { data: { notificationPrefs: { messages: false, digest: true } } });
    expect(put.ok()).toBeTruthy();

    const me = await (await page.request.get('/api/profile')).json();
    expect(me.user.notificationPrefs.messages).toBe(false);
    expect(me.user.notificationPrefs.digest).toBe(true);
  } finally {
    await cleanupByEmail(email);
  }
});

// The email-delivery audit (#668) added the `mentorship` and `meetingReminders`
// opt-out categories. Verify they render in the account settings UI and that
// opting out through the UI persists across a reload.
test('the audit categories opt out through the account settings UI', async ({ page }) => {
  const email = uniqueEmail('np-cat');
  await seedUser(email, 'UserPass123', 'MENTEE', 'NP Cat');

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await gotoSettled(page, '/account');

    const mentorship = page.locator('label', { hasText: 'Mentorship updates' }).getByRole('checkbox');
    const meetings = page.locator('label', { hasText: 'Meeting reminders' }).getByRole('checkbox');
    // Both audit categories are present and default to ON (opted in).
    await expect(mentorship).toBeVisible();
    await expect(meetings).toBeVisible();
    await expect(mentorship).toBeChecked();

    // Opt out of mentorship emails via the UI (auto-saves to /api/profile).
    await mentorship.uncheck();
    await expect
      .poll(async () => {
        const me = await (await page.request.get('/api/profile')).json();
        return me.user.notificationPrefs?.mentorship;
      })
      .toBe(false);

    // The opt-out survives a reload; unrelated categories stay opted in.
    await page.reload();
    await expect(page.locator('label', { hasText: 'Mentorship updates' }).getByRole('checkbox')).not.toBeChecked();
    await expect(page.locator('label', { hasText: 'Meeting reminders' }).getByRole('checkbox')).toBeChecked();
  } finally {
    await cleanupByEmail(email);
  }
});

// The per-group e-mail switches (#1444) live in the same card as the legacy
// in-app list above and write into the same notificationPrefs JSON column, under
// prefixed `email:<group>` keys. Two things have to hold, and only one of them
// is visible: the switch persists, and it does NOT take the legacy keys with it.
// /api/profile merges the switches it is sent into that column; replacing it
// would silently wipe every in-app opt-out the user had — a data-loss bug nobody
// would notice for months.
test('an e-mail group opts out through account settings without clobbering the legacy keys', async ({ page }) => {
  const email = uniqueEmail('np-group');
  const user = await seedUser(email, 'UserPass123', 'MENTEE', 'NP Group');

  try {
    // A pre-existing legacy opt-out, recorded the way the older UI records it.
    await prisma.user.update({
      where: { id: user.id },
      data: { notificationPrefs: { documents: false, messages: true } },
    });

    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await gotoSettled(page, '/account');
    // Targeted by testid: the group names are full sentences of their own and a
    // `label`/`getByText` locator here would collide with the legacy list in the
    // same card (Playwright's hasText is a case-insensitive substring match).
    const digests = page.getByTestId('email-group-toggle-digests');
    await expect(digests).toBeVisible({ timeout: 15_000 });
    // ENABLED, not merely visible. The switch renders before GET /api/profile
    // answers, and until it does `notifPrefs` is still the empty placeholder —
    // so a click in that window used to PUT `{ 'email:digests': false }` over
    // the top of the whole blob and delete `documents`/`messages` outright. It
    // stays disabled until the stored preferences arrive; this is the assertion
    // that would catch that guard being removed, because `uncheck()` below
    // auto-waits for enabled and would otherwise hide the regression.
    await expect(digests).toBeEnabled({ timeout: 15_000 });
    // Nobody has touched it, so it reads as ON — silence is not consent to stop.
    await expect(digests).toBeChecked();

    // Sign-in and security mail has no switch at all, only an "always sent" row.
    await expect(page.getByTestId('email-group-toggle-account_security')).toHaveCount(0);
    await expect(page.getByTestId('email-group-essential-account_security')).toBeVisible();

    await digests.uncheck();
    await expect
      .poll(async () => {
        const me = await (await page.request.get('/api/profile')).json();
        return me.user.notificationPrefs?.['email:digests'];
      })
      .toBe(false);

    // The legacy keys survived the write, and the opt-out survives a reload.
    const me = await (await page.request.get('/api/profile')).json();
    expect(me.user.notificationPrefs.documents).toBe(false);
    expect(me.user.notificationPrefs.messages).toBe(true);

    await page.reload();
    await expect(page.getByTestId('email-group-toggle-digests')).not.toBeChecked();
    // The legacy `documents: false` resolves forward onto its group, so that
    // switch reads OFF even though no `email:` key was ever written for it.
    await expect(page.getByTestId('email-group-toggle-task_reminders')).not.toBeChecked();
  } finally {
    await cleanupByEmail(email);
  }
});

/**
 * #1426 — the "Messages" category silences e-mail but not the in-app bell.
 *
 * `notificationCategoryAllowed` and the `notifyIfAllowed` wrapper both exist and
 * both document that a category switch covers every channel; the message paths
 * simply called bare `notify()` four lines above an e-mail branch that did check.
 * `unsubscribe.legacyHint` promises users in all three locales that these
 * switches gate the in-app notifications as well as defaulting the e-mail group
 * they map to — this makes the in-app half true.
 */
test('turning Messages off stops the in-app notification too, not only the email', async ({ page }) => {
  const mentorEmail = uniqueEmail('np-msg-mentor');
  const menteeEmail = uniqueEmail('np-msg-mentee');
  const optedInEmail = uniqueEmail('np-msg-optedin');
  const pw = 'NotifPrefs123!';
  const mentor = await seedUser(mentorEmail, pw, 'MENTOR', 'NP Msg Mentor');
  const mentee = await seedUser(menteeEmail, pw, 'MENTEE', 'NP Msg Mentee');
  const optedIn = await seedUser(optedInEmail, pw, 'MENTEE', 'NP Msg OptedIn');
  const optedOutRelation = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' },
  });
  const controlRelation = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: optedIn.id, status: 'ACTIVE' },
  });
  // One mentee opts out; the other is the control, so a test that silenced
  // everything would not pass either.
  await prisma.user.update({ where: { id: mentee.id }, data: { notificationPrefs: { messages: false } } });

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', mentorEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });

    for (const relationId of [optedOutRelation.id, controlRelation.id]) {
      const res = await page.request.post('/api/messages', {
        data: { relationId, body: 'Preference check' },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    }

    // The opted-out mentee gets no bell row…
    await expect
      .poll(async () => prisma.notification.count({ where: { userId: mentee.id, type: { startsWith: 'message.' } } }), { timeout: 10_000 })
      .toBe(0);
    // …while the message itself was still delivered to the thread. Opting out of
    // the notification is not opting out of the conversation.
    expect(await prisma.message.count({ where: { relationId: optedOutRelation.id } })).toBe(1);

    // The control mentee still gets one, proving the gate is selective.
    await expect
      .poll(async () => prisma.notification.count({ where: { userId: optedIn.id, type: { startsWith: 'message.' } } }), { timeout: 10_000 })
      .toBe(1);
  } finally {
    await prisma.notification.deleteMany({ where: { userId: { in: [mentee.id, optedIn.id] } } });
    await prisma.message.deleteMany({ where: { relationId: { in: [optedOutRelation.id, controlRelation.id] } } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: { in: [optedOutRelation.id, controlRelation.id] } } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(optedInEmail);
    await cleanupByEmail(mentorEmail);
  }
});

/**
 * A legacy category is still the back-compat default for the e-mail group it
 * maps to (`mentorship` → `mentorship_lifecycle`), and both switch lists live in
 * the same card. `groupPrefs` was resolved once at load and never recomputed on
 * a legacy toggle, so unticking a category left the group switch above it
 * showing the old answer until the page was reloaded — the card contradicting
 * itself about mail that had in fact just been switched off.
 */
test('unticking a legacy category moves the e-mail group switch it maps to, with no reload', async ({ page }) => {
  const email = uniqueEmail('np-resolve');
  await seedUser(email, 'UserPass123', 'MENTEE', 'NP Resolve');

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await gotoSettled(page, '/account');
    const group = page.getByTestId('email-group-toggle-mentorship_lifecycle');
    // Enabled, not merely visible: the switches stay disabled until GET
    // /api/profile has answered, and this assertion is what makes the checks
    // below about the *resolved* state rather than the placeholder.
    await expect(group).toBeEnabled({ timeout: 15_000 });
    await expect(group).toBeChecked();

    const legacy = page.locator('label', { hasText: 'Mentorship updates' }).getByRole('checkbox');
    await legacy.uncheck();

    // No page.reload() anywhere in here on purpose — that is the bug.
    await expect(group).not.toBeChecked();
    // Only the mapped group moved; the others are untouched.
    await expect(page.getByTestId('email-group-toggle-digests')).toBeChecked();

    await expect
      .poll(async () => {
        const me = await (await page.request.get('/api/profile')).json();
        return me.user.notificationPrefs?.mentorship;
      })
      .toBe(false);
  } finally {
    await cleanupByEmail(email);
  }
});

// The channel matrix and quiet hours (#1714) share the column with the switches;
// neither endpoint may drop the other's keys.
test('the channel matrix and quiet hours save through the account page and survive a category switch', async ({ page }) => {
  const email = uniqueEmail('np-matrix');
  await seedUser(email, 'UserPass123', 'MENTEE', 'NP Matrix');

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await gotoSettled(page, '/account');
    const deadlinesEmail = page.getByTestId('channel-deadlines-email');
    await expect(deadlinesEmail).toBeEnabled({ timeout: 15_000 });
    await expect(deadlinesEmail).toBeChecked();
    await deadlinesEmail.uncheck();
    await expect(deadlinesEmail).not.toBeChecked();
    await expect(deadlinesEmail).toBeEnabled();
    await page.getByTestId('channel-deadlines-push').check();
    await expect(page.getByTestId('channel-deadlines-push')).toBeEnabled();
    // A category that sends no mail by design offers no e-mail box to tick.
    await expect(page.getByTestId('channel-newsletter-email')).toBeDisabled();

    await page.getByTestId('quiet-hours-toggle').check();
    await page.getByTestId('quiet-hours-start').fill('22:00');
    await page.getByTestId('quiet-hours-end').fill('07:30');
    await page.getByTestId('quiet-hours-save').click();
    await expect(page.getByTestId('quiet-hours-status')).toBeVisible();

    // A legacy category switch is saved through /api/profile …
    await page.locator('label', { hasText: 'Mentorship updates' }).getByRole('checkbox').uncheck();
    await expect
      .poll(async () => (await (await page.request.get('/api/profile')).json()).user.notificationPrefs?.mentorship)
      .toBe(false);

    // … and the matrix and quiet hours are still there.
    const view = await (await page.request.get('/api/account/notification-channels')).json();
    const deadlines = view.categories.find((c: { id: string }) => c.id === 'deadlines');
    expect(deadlines.channels.find((c: { channel: string }) => c.channel === 'email').value).toBe(false);
    expect(deadlines.channels.find((c: { channel: string }) => c.channel === 'push').value).toBe(true);
    expect(view.quietHours).toEqual({ start: '22:00', end: '07:30' });

    await page.reload();
    await expect(page.getByTestId('channel-deadlines-email')).not.toBeChecked({ timeout: 15_000 });
    await expect(page.getByTestId('quiet-hours-start')).toHaveValue('22:00');
  } finally {
    await cleanupByEmail(email);
  }
});

test('the channel endpoint refuses what the router would ignore', async ({ page }) => {
  const email = uniqueEmail('np-matrix-api');
  await seedUser(email, 'UserPass123', 'MENTEE', 'NP Matrix Api');

  try {
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    const put = (data: object) => page.request.put('/api/account/notification-channels', { data });
    expect((await put({ channels: { newsletter: { email: true } } })).status()).toBe(400);
    expect((await put({ channels: { newsletter: { push: true } } })).status()).toBe(400);
    expect((await put({ channels: { nope: { push: true } } })).status()).toBe(400);
    expect((await put({ quietHours: { start: '08:00', end: '08:00' } })).status()).toBe(400);
    expect((await put({ quietHours: { start: '21:00', end: '08:00', tz: 'Mars/Base' } })).status()).toBe(400);
    expect((await put({ quietHours: { start: '21:00', end: '08:00', tz: 'Europe/Berlin' } })).ok()).toBeTruthy();
    // null clears back to the default.
    expect((await put({ quietHours: null })).ok()).toBeTruthy();
    const me = await (await page.request.get('/api/profile')).json();
    expect(me.user.notificationPrefs?.quietHours).toBeUndefined();
  } finally {
    await cleanupByEmail(email);
  }
});

// The column has several writers that know nothing of each other. A tab opened
// before the person left a group through a mail's footer link must not put the
// group back when any other switch is flipped in it.
test('a switch flipped in an old tab does not undo an unsubscribe made meanwhile', async ({ page, request }) => {
  const email = uniqueEmail('np-stale');
  const user = await seedUser(email, 'UserPass123', 'MENTEE', 'NP Stale');

  try {
    await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { 'email:digests': true } } });
    await gotoSettled(page, '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'UserPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await gotoSettled(page, '/account');
    const mentorship = page.locator('label', { hasText: 'Mentorship updates' }).getByRole('checkbox');
    await expect(mentorship).toBeEnabled({ timeout: 15_000 });

    // Meanwhile, from a mail client with no session.
    const left = await request.post('/api/unsubscribe', { data: { token: makeUnsubscribeToken(user.id, 'digests') } });
    expect(left.status()).toBe(200);

    await mentorship.uncheck();
    await expect
      .poll(async () => (await prisma.user.findUnique({ where: { id: user.id } }))?.notificationPrefs)
      .toEqual({ 'email:digests': false, mentorship: false });
  } finally {
    await cleanupByEmail(email);
  }
});

test('opt-outs arriving at the same moment all take effect', async ({ request }) => {
  const email = uniqueEmail('np-race');
  const user = await seedUser(email, 'UserPass123', 'MENTEE', 'NP Race');
  const groups = ['digests', 'announcements', 'task_reminders', 'surveys'] as const;

  try {
    const answers = await Promise.all([
      ...groups.map((g) => request.post('/api/unsubscribe', { data: { token: makeUnsubscribeToken(user.id, g) } })),
      request.post('/api/newsletter/unsubscribe', { data: { token: makeNewsletterToken(user.id) } }),
    ]);
    expect(answers.map((r) => r.status())).toEqual([200, 200, 200, 200, 200]);
    const stored = await prisma.user.findUnique({ where: { id: user.id }, select: { notificationPrefs: true } });
    expect(stored?.notificationPrefs).toEqual({
      ...Object.fromEntries(groups.map((g) => [`email:${g}`, false])),
      newsletter: false,
    });
  } finally {
    await cleanupByEmail(email);
  }
});
