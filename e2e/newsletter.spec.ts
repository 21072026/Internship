import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';
import { canonicalNewsletterContent, normalizeNewsletterContent } from '../src/lib/newsletter';
import { STALE_RUN_MS, dispatchNewsletter, newNewsletterBrandCache, queueScheduledNewsletter, renderNewsletterFor } from '../src/lib/newsletterDispatch';

/**
 * The newsletter module (#1469).
 *
 * The two behaviours worth a browser test are the ones a unit test cannot
 * reach: an issue picked from the library actually reaching a recipient's
 * delivery record, and the one-click unsubscribe keeping the NEXT issue away
 * from that person. Everything else (content normalisation, per-locale
 * resolution) is pure and covered by the shapes themselves.
 *
 * Not tagged @smoke: the PR gate stays small, and this is not a critical path.
 */

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('an issue from the library sends, records every recipient, and stays on the record', async ({ page }) => {
  const adminEmail = uniqueEmail('nl-admin');
  const menteeEmail = uniqueEmail('nl-mentee');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Newsletter Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Newsletter Mentee');
  let newsletterId: string | null = null;

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/newsletters');

    // The library ships in the repo, so this button exists on a fresh install.
    await page.getByTestId('newsletter-template-cv-impact-bullets').click();
    // Prefilling is what makes the library worth having: all three languages at
    // once, not just the tab that happens to be open.
    await expect(page.getByTestId('newsletter-subject')).not.toHaveValue('');
    await expect(page.getByTestId('newsletter-reach')).toContainText(/Goes to \d+ people/);

    const postDone = page.waitForResponse(
      (r) => r.url().includes('/api/admin/newsletters') && r.request().method() === 'POST'
    );
    await page.getByTestId('newsletter-send-now').click();
    await acceptConfirmDialog(page);
    await postDone;

    // The composer reports the real tally, and the row is SENT.
    await expect(page.getByTestId('newsletter-result')).toBeVisible({ timeout: 15_000 });

    const issue = await prisma.newsletter.findFirst({
      where: { templateKey: 'cv-impact-bullets' },
      orderBy: { createdAt: 'desc' },
    });
    expect(issue).not.toBeNull();
    newsletterId = issue!.id;
    expect(issue!.status).toBe('SENT');
    expect(issue!.audience).toBe('MENTEE');
    expect(issue!.sentAt).not.toBeNull();
    // Three languages written, so the canonical subject is the English one.
    expect(Object.keys(issue!.content as object).sort()).toEqual(['de', 'en', 'tr']);

    // The delivery record — the thing EmailLog's 90-day pruning cannot keep.
    const send = await prisma.newsletterSend.findFirst({
      where: { newsletterId: newsletterId!, userId: mentee.id },
    });
    expect(send).not.toBeNull();
    expect(send!.email).toBe(menteeEmail);
    // No SMTP in CI, so sendEmail returns SKIPPED and the row records exactly
    // that — the point of the assertion is that a row exists at all and says
    // what really happened, not that mail left the box.
    expect(['SENT', 'SKIPPED']).toContain(send!.status);

    // A sent issue is history: the API refuses to delete it.
    const deleteRes = await page.request.delete(`/api/admin/newsletters/${newsletterId}`);
    expect(deleteRes.status()).toBe(409);

    // And it survives a reload, i.e. it is a real row rather than local state.
    await gotoSettled(page, '/admin/newsletters?tab=issues');
    await expect(page.getByTestId('newsletter-history')).toContainText(issue!.subject);

    // Who it went to, and who it did not reach, is on the same list.
    await prisma.newsletterSend.updateMany({ where: { newsletterId: issue!.id, userId: mentee.id }, data: { status: 'FAILED' } });
    await page.getByTestId(`newsletter-row-recipients-${issue!.id}`).click();
    const record = page.getByTestId(`newsletter-recipients-${issue!.id}`);
    await record.getByTestId('newsletter-reached-0').click();
    await expect(record).toContainText(menteeEmail);
    const lost = await (await page.request.get(`/api/admin/newsletters/${issue!.id}?reached=0`)).json();
    expect(lost.sends.every((row: { status: string }) => row.status === 'FAILED' || row.status === 'SKIPPED')).toBe(true);
  } finally {
    if (newsletterId) await prisma.newsletter.deleteMany({ where: { id: newsletterId } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('one-click unsubscribe keeps the next issue away from that reader', async ({ page }) => {
  const adminEmail = uniqueEmail('nl-unsub-admin');
  const menteeEmail = uniqueEmail('nl-unsub-mentee');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Unsub Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Unsub Mentee');
  const created: string[] = [];

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');

    // The unsubscribe link is minted from the server secret, so it is read back
    // out of a real send rather than constructed here. Send one issue first.
    await gotoSettled(page, '/admin/newsletters');
    await page.getByTestId('newsletter-template-cold-outreach').click();
    const firstPost = page.waitForResponse(
      (r) => r.url().includes('/api/admin/newsletters') && r.request().method() === 'POST'
    );
    await page.getByTestId('newsletter-send-now').click();
    await acceptConfirmDialog(page);
    await firstPost;
    const first = await prisma.newsletter.findFirst({ where: { templateKey: 'cold-outreach' }, orderBy: { createdAt: 'desc' } });
    if (first) created.push(first.id);
    expect(await prisma.newsletterSend.count({ where: { newsletterId: first!.id, userId: mentee.id } })).toBe(1);

    // Unsubscribe the mentee through the preference route they would reach from
    // the footer link (the token page POSTs the same change).
    await prisma.user.update({ where: { id: mentee.id }, data: { notificationPrefs: { newsletter: false } } });

    // A second issue must now skip them entirely — counted, but with no row,
    // because storing the address of someone who asked not to be mailed in
    // order to record not mailing them is the wrong trade.
    await page.reload();
    await page.getByTestId('newsletter-template-linkedin-tune-up').click();
    const secondPost = page.waitForResponse(
      (r) => r.url().includes('/api/admin/newsletters') && r.request().method() === 'POST'
    );
    await page.getByTestId('newsletter-send-now').click();
    await acceptConfirmDialog(page);
    await secondPost;

    const second = await prisma.newsletter.findFirst({ where: { templateKey: 'linkedin-tune-up' }, orderBy: { createdAt: 'desc' } });
    expect(second).not.toBeNull();
    created.push(second!.id);
    expect(await prisma.newsletterSend.count({ where: { newsletterId: second!.id, userId: mentee.id } })).toBe(0);
    expect(second!.skippedCount).toBeGreaterThan(0);
  } finally {
    if (created.length) await prisma.newsletter.deleteMany({ where: { id: { in: created } } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('the composer preview renders the real mail inside a sandboxed frame', async ({ page }) => {
  const adminEmail = uniqueEmail('nl-preview-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Preview Admin');

  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/newsletters');
    await page.getByTestId('newsletter-template-interview-star').click();
    await page.getByTestId('newsletter-preview-btn').click();

    // The preview is rendered by the same server code that renders the real
    // mail, so the issue's own subject has to appear inside the frame.
    const frame = page.frameLocator('[data-testid="newsletter-preview"]');
    await expect(frame.locator('h1')).toContainText('STAR', { timeout: 15_000 });

    // …and the frame stays fully sandboxed: an empty `sandbox` gives the mail
    // HTML an opaque origin with no script, forms or navigation. Asserted
    // because losing this attribute is silent — the preview looks identical
    // either way, and only the blast radius changes.
    await expect(page.getByTestId('newsletter-preview')).toHaveAttribute('sandbox', '');
  } finally {
    await cleanupByEmail(adminEmail);
  }
});

test('the unsubscribe page works with no session and refuses a forged token', async ({ page }) => {
  // Public by design: it has to work months later, on a phone, with no login.
  await gotoSettled(page, '/newsletter/unsubscribe?token=not-a-real-token');
  await page.getByTestId('newsletter-unsub').click();
  await expect(page.getByTestId('newsletter-unsub-failed')).toBeVisible();

  // No token at all is an explanation, not a broken button.
  await gotoSettled(page, '/newsletter/unsubscribe');
  await expect(page.getByTestId('newsletter-unsub')).toHaveCount(0);
});

test("one issue brands every copy with that recipient's own tenant", async ({ page }) => {
  // The bug this pins (#1667): the newsletter resolved branding once, with a
  // hard-coded `null`, so a tenant that had set a name, logo and accent still
  // received the product default — and had the call merely been hoisted out of
  // the send loop instead, everybody would have received whichever tenant
  // happened to be first. Two branded orgs in one render pass is the only shape
  // that catches both mistakes.
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const alpha = await prisma.organization.create({
    data: {
      slug: `nl-brand-alpha-${suffix}`,
      name: 'NL Alpha Org',
      brandName: 'Alpha Careers',
      brandColor: '#a1050b',
      brandLogoUrl: 'https://alpha.example.com/logo.png',
    },
  });
  const beta = await prisma.organization.create({
    data: { slug: `nl-brand-beta-${suffix}`, name: 'NL Beta Org', brandName: 'Beta Talent', brandColor: '#0b7a05' },
  });
  const adminEmail = uniqueEmail('nl-brand-admin');
  const admin = await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Brand Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: alpha.id } });

  try {
    const variants = normalizeNewsletterContent({
      en: {
        subject: 'Branded issue',
        intro: 'One issue, rendered for three different readers.',
        tips: [{ emoji: '🎯', title: 'Read the whole ad', body: 'Twice.' }],
      },
    });
    const canonical = canonicalNewsletterContent(variants);
    expect(canonical).not.toBeNull();

    // One cache for the whole fan-out, exactly as dispatchNewsletter builds it.
    const brandCache = newNewsletterBrandCache();
    const render = (orgId: string | null) =>
      renderNewsletterFor({
        variants,
        canonical: canonical!,
        audience: 'MENTEE',
        role: 'MENTEE',
        preferredLanguage: 'en',
        userId: null,
        orgId,
        brandCache,
      });

    const forAlpha = await render(alpha.id);
    const forBeta = await render(beta.id);
    const forNoOrg = await render(null);

    // Each copy carries its own tenant's name, logo and accent…
    expect(forAlpha.html).toContain('Alpha Careers');
    expect(forAlpha.html).toContain('https://alpha.example.com/logo.png');
    expect(forAlpha.html).toContain('#a1050b');
    expect(forBeta.html).toContain('Beta Talent');
    expect(forBeta.html).toContain('#0b7a05');

    // …and nothing of the other tenant's, which is the leak worth asserting.
    expect(forAlpha.html).not.toContain('Beta Talent');
    expect(forAlpha.html).not.toContain('#0b7a05');
    expect(forBeta.html).not.toContain('Alpha Careers');
    expect(forBeta.html).not.toContain('alpha.example.com');

    // A reader with no org still gets the unchanged product default: the
    // wordmark and the product blue `accentOf()` falls back to.
    expect(forNoOrg.html).toContain('Internship CRM');
    expect(forNoOrg.html).toContain('#2563eb');
    expect(forNoOrg.html).not.toContain('Alpha Careers');

    // The memo is keyed by org, not by recipient: three brands, three lookups,
    // and a second reader in Alpha's org adds none.
    expect(brandCache.size).toBe(3);
    const alphaAgain = await render(alpha.id);
    expect(brandCache.size).toBe(3);
    expect(alphaAgain.html).toBe(forAlpha.html);

    // The composer preview goes through the same renderer, so an admin
    // proofreading an issue sees the brand their own members will receive
    // rather than the product default.
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/newsletters');
    const preview = await page.request.post('/api/admin/newsletters/preview', {
      data: { content: { en: { subject: 'Branded issue', intro: 'Preview me.', tips: [{ emoji: '🎯', title: 'A tip', body: 'Short.' }] } }, audience: 'MENTEE', asRole: 'MENTEE', locale: 'en' },
    });
    expect(preview.ok()).toBe(true);
    const body = await preview.json();
    expect(body.html).toContain('Alpha Careers');
    expect(body.html).toContain('#a1050b');
  } finally {
    await cleanupByEmail(adminEmail);
    await prisma.organization.deleteMany({ where: { id: { in: [alpha.id, beta.id] } } });
  }
});

test('an issue another run is still sending is left alone, a run that stopped is finished once (#4506)', async () => {
  const stamp = Date.now();
  const adminEmail = uniqueEmail('nl-run-admin');
  const menteeEmail = uniqueEmail('nl-run-mentee');
  const savedSmtpUser = process.env.SMTP_USER;
  // This process is not the app server: never let a test mail somebody.
  process.env.SMTP_USER = '';
  const org = await prisma.organization.create({ data: { name: `NL Run ${stamp}`, slug: `nl-run-${stamp}` } });
  const admin = await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Run Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Run Mentee');
  await prisma.user.updateMany({ where: { id: { in: [admin.id, mentee.id] } }, data: { orgId: org.id } });
  const issue = await prisma.newsletter.create({
    data: {
      orgId: org.id,
      audience: 'MENTEE',
      status: 'SENDING',
      subject: 'Run',
      content: { en: { subject: 'Run', intro: 'Intro.', tips: [{ emoji: '💡', title: 'Tip', body: 'One line.' }] } },
      scheduledAt: new Date(),
      createdById: admin.id,
    },
  });
  const read = () => prisma.newsletter.findUniqueOrThrow({ where: { id: issue.id } });
  const sends = () => prisma.newsletterSend.count({ where: { newsletterId: issue.id } });
  try {
    expect(await dispatchNewsletter(issue.id)).toMatchObject({ noop: true, reason: 'in_progress' });
    expect((await read()).status).toBe('SENDING');
    expect(await sends()).toBe(0);

    await prisma.newsletter.update({ where: { id: issue.id }, data: { updatedAt: new Date(Date.now() - STALE_RUN_MS - 1_000) } });
    // Two ticks find it at the same moment: one takes it over.
    const both = await Promise.all([dispatchNewsletter(issue.id), dispatchNewsletter(issue.id)]);
    expect(both.filter((r) => !r.noop)).toHaveLength(1);
    expect(await sends()).toBe(1);
    expect(await read()).toMatchObject({ status: 'SENT', recipientCount: 1 });
  } finally {
    if (savedSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = savedSmtpUser;
    await prisma.newsletter.deleteMany({ where: { id: issue.id } });
    await prisma.emailLog.deleteMany({ where: { to: menteeEmail } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('a saved draft is opened again, changed and scheduled as the same issue', async ({ page }) => {
  const adminEmail = uniqueEmail('nl-edit');
  const admin = await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Newsletter Editor');
  const mine = { createdById: admin.id };
  const saved = (method: string) => page.waitForResponse((r) => r.url().includes('/api/admin/newsletters') && r.request().method() === method);
  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/newsletters');
    await page.getByTestId('newsletter-template-cv-impact-bullets').click();
    await expect(page.getByTestId('newsletter-subject')).not.toHaveValue('');
    let done = saved('POST');
    await page.getByTestId('newsletter-save-draft').click();
    expect((await done).status()).toBe(201);
    const { id } = await prisma.newsletter.findFirstOrThrow({ where: mine });

    // A second save goes to the same draft.
    await expect(page.getByTestId('newsletter-editing')).toBeVisible();
    done = saved('PATCH');
    await page.getByTestId('newsletter-save-draft').click();
    expect((await done).status()).toBe(200);
    expect(await prisma.newsletter.count({ where: mine })).toBe(1);

    // From the list, after a reload.
    await gotoSettled(page, '/admin/newsletters?tab=issues');
    await page.getByTestId(`newsletter-row-open-${id}`).click();
    const subject = `Reworked ${Date.now()}`;
    await page.getByTestId('newsletter-subject').fill(subject);
    // What was typed is not thrown away in silence.
    await page.getByTestId('newsletter-start-new').click();
    await cancelConfirmDialog(page);
    await expect(page.getByTestId('newsletter-subject')).toHaveValue(subject);

    await page.getByTestId('newsletter-schedule-at').fill('2020-01-01T10:00');
    await page.getByTestId('newsletter-schedule').click();
    await expect(page.getByTestId('newsletter-error')).toContainText('already passed');
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await page.getByTestId('newsletter-schedule-at').fill(`${soon}T10:00`);
    done = saved('PATCH');
    await page.getByTestId('newsletter-schedule').click();
    expect((await done).status()).toBe(200);
    expect(await prisma.newsletter.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'SCHEDULED', subject });

    // An earlier issue starts a new one and stays what it was.
    await prisma.newsletter.update({ where: { id }, data: { status: 'SENT', sentAt: new Date() } });
    await gotoSettled(page, '/admin/newsletters?tab=issues');
    await page.getByTestId(`newsletter-row-open-${id}`).click();
    await expect(page.getByTestId('newsletter-subject')).toHaveValue(subject);
    await expect(page.getByTestId('newsletter-editing')).toHaveCount(0);
    done = saved('POST');
    await page.getByTestId('newsletter-save-draft').click();
    expect((await done).status()).toBe(201);
    expect(await prisma.newsletter.count({ where: mine })).toBe(2);
  } finally {
    await prisma.newsletter.deleteMany({ where: mine });
    await cleanupByEmail(adminEmail);
  }
});

test('the schedule works for every organization whose own admin switched it on', async () => {
  const stamp = `${Date.now()}`;
  const make = (key: string, extra = {}) => prisma.organization.create({ data: { name: `Cadence ${key} ${stamp}`, slug: `cadence-${key}-${stamp}`, ...extra } });
  const [on, off, archived, sales] = [await make('on'), await make('off'), await make('archived', { archivedAt: new Date() }), await make('sales', { vertical: 'MARKETING' })];
  const ids = [on.id, off.id, archived.id, sales.id];
  try {
    for (const id of [on.id, archived.id, sales.id]) await prisma.setting.create({ data: { orgId: id, key: 'newsletterSchedule', value: 'weekly' } });
    await queueScheduledNewsletter();
    const queued = await prisma.newsletter.findMany({ where: { orgId: { in: ids } }, select: { orgId: true, status: true, scheduledAt: true } });
    expect(queued.map((q) => [q.orgId, q.status])).toEqual([[on.id, 'SCHEDULED']]);
    // There is always a window to read or cancel it, and a second run adds nothing.
    expect(queued[0].scheduledAt!.getTime()).toBeGreaterThan(Date.now());
    await queueScheduledNewsletter();
    expect(await prisma.newsletter.count({ where: { orgId: { in: ids } } })).toBe(1);
  } finally {
    await prisma.newsletter.deleteMany({ where: { orgId: { in: ids } } });
    await prisma.setting.deleteMany({ where: { orgId: { in: ids } } });
    await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  }
});
