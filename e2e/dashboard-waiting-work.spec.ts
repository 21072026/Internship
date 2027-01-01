import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// Queues that sit above another list: an admin who does not open that page
// learned of them only from a notification.
test('the dashboard counts mentorship requests and documents that wait for an answer', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Waiting ${stamp}`, slug: `waiting-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('waiting-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Waiting Admin', org.id);
  const mentee = await seedUser(uniqueEmail('waiting-mentee'), 'AdminPass123', 'MENTEE', 'Waiting Mentee', org.id);
  const document = (title: string, steps: ('ADMIN' | 'MENTOR')[]) => prisma.document.create({
    data: {
      title, filename: `${title}.pdf`, contentType: 'application/pdf', size: 1, data: Buffer.from('x'), ownerId: mentee.id, uploaderId: mentee.id, reviewStatus: 'PENDING',
      reviews: { create: steps.map((reviewerRole, i) => ({ orgId: org.id, step: i + 1, reviewerRole })) },
    },
  });
  try {
    await prisma.mentorshipRequest.create({ data: { menteeId: mentee.id } });
    await document('contract', ['ADMIN']);
    // The mentor answers first: nothing for the admin to do yet.
    await document('report', ['MENTOR', 'ADMIN']);

    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await expect(page.getByTestId('dashboard-mentor-requests')).toContainText('1');
    await expect(page.getByTestId('dashboard-document-reviews')).toContainText('1');
    await page.getByTestId('dashboard-mentor-requests').click();
    await expect(page.getByTestId('request-queue')).toContainText('Waiting Mentee');
    await page.goto('/admin');
    await page.getByTestId('dashboard-document-reviews').click();
    await expect(page).toHaveURL(/\/admin\/documents/);
    await expect(page.getByText('contract', { exact: true })).toBeVisible();
  } finally {
    await prisma.document.deleteMany({ where: { ownerId: mentee.id } });
    await prisma.mentorshipRequest.deleteMany({ where: { menteeId: mentee.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});

// Both stop working while nobody has the integrations page open.
test('the dashboard names a webhook that was switched off and an API key about to lapse', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Lapsing ${stamp}`, slug: `lapsing-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('lapsing-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Lapsing Admin', org.id);
  // Without anybody in it the dashboard shows the first steps instead.
  const mentee = await seedUser(uniqueEmail('lapsing-mentee'), 'AdminPass123', 'MENTEE', 'Lapsing Mentee', org.id);
  const days = (n: number) => new Date(Date.now() + n * 86_400_000);
  const key = (name: string, data: { expiresAt: Date | null; lastUsedAt: Date | null; revokedAt?: Date }) =>
    prisma.apiKey.create({ data: { orgId: org.id, name, hashedKey: `${name}-${stamp}`, ...data } });
  const hook = (data: { active: boolean; disabledAt: Date | null }) =>
    prisma.webhook.create({ data: { orgId: org.id, url: 'https://hooks.example.com/x', secret: 's', events: [], disabledReason: data.disabledAt ? 'HTTP 500' : null, ...data } });
  try {
    const ending = await key('ending', { expiresAt: days(5), lastUsedAt: days(-1) });
    const idle = await key('idle', { expiresAt: days(5), lastUsedAt: days(-90) });
    await key('later', { expiresAt: days(60), lastUsedAt: days(-1) });
    await key('revoked', { expiresAt: days(5), lastUsedAt: days(-1), revokedAt: days(-1) });
    const off = await hook({ active: true, disabledAt: days(-1) });
    await hook({ active: true, disabledAt: null });
    // Paused by a person: nothing to attend to.
    await hook({ active: false, disabledAt: days(-1) });

    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await expect(page.getByTestId('dashboard-keys-ending')).toContainText('1');
    await expect(page.getByTestId('dashboard-webhooks-off')).toContainText('1');
    await page.getByTestId('dashboard-webhooks-off').click();
    await expect(page.getByTestId(`webhook-disabled-${off.id}`)).toBeVisible();
    await expect(page.getByTestId(`api-key-ending-${ending.id}`)).toBeVisible();
    await expect(page.getByTestId(`api-key-ending-${idle.id}`)).toHaveCount(0);
  } finally {
    await prisma.webhook.deleteMany({ where: { orgId: org.id } });
    await prisma.apiKey.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});

// A rule that is on and does nothing looks like one that works until its page is opened.
test('the dashboard counts automations and nudges that are on and do not work', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Rules ${stamp}`, slug: `rules-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('rules-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Rules Admin', org.id);
  const mentee = await seedUser(uniqueEmail('rules-mentee'), 'AdminPass123', 'MENTEE', 'Rules Mentee', org.id);
  const hour = (n: number) => new Date(Date.now() + n * 3_600_000);
  const rule = (name: string, enabled: boolean, actions: object[]) => prisma.automationRule.create({
    data: { orgId: org.id, name, enabled, trigger: 'STAGE_ENTRY', stageKey: 'HIRED_660', conditions: [], actions: actions as never, lastSimulatedAt: hour(-48) },
  });
  const run = (ruleId: string, n: number, status: string, at: number) => prisma.automationRun.create({
    data: { orgId: org.id, ruleId, eventId: `rules-${stamp}-${n}`, relationId: 'none', fromStage: 'HIREABLE_600', toStage: 'HIRED_660', status, results: [], createdAt: hour(at) },
  });
  const notify = [{ type: 'notifyRole', role: 'mentor' }];
  const nudge = (name: string, tag: string | null) => prisma.nudgeRule.create({
    data: { orgId: org.id, name, enabled: true, trigger: { kind: 'scan' }, segment: { conditions: tag ? [{ field: 'tag', op: 'has', value: tag }] : [] } },
  });
  try {
    const failing = await rule('Failing rule', true, notify);
    await run(failing.id, 1, 'SUCCESS', -5);
    await run(failing.id, 2, 'FAILED', -2);
    const recovered = await rule('Recovered rule', true, notify);
    await run(recovered.id, 3, 'FAILED', -5);
    await run(recovered.id, 4, 'SUCCESS', -2);
    await rule('Gone tag', true, [{ type: 'addTag', tagId: 'deleted-tag' }]);
    await rule('Gone tag, off', false, [{ type: 'addTag', tagId: 'deleted-tag' }]);
    await nudge('Gone tag nudge', 'deleted-tag');
    await nudge('Good nudge', null);

    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await expect(page.getByTestId('dashboard-rules-troubled')).toContainText('2');
    await expect(page.getByTestId('dashboard-nudges-troubled')).toContainText('1');
    await page.getByTestId('dashboard-rules-troubled').click();
    await expect(page.getByTestId(`automation-failed-${failing.id}`)).toBeVisible();
    await expect(page.getByTestId(`automation-failed-${recovered.id}`)).toHaveCount(0);

    // Its link opens the log narrowed to that rule's failed runs; a reload keeps it.
    await page.getByTestId(`automation-failed-${failing.id}`).getByRole('link').click();
    const statuses = page.getByTestId('automation-run-status');
    await expect(statuses).toHaveCount(1);
    await expect(page).toHaveURL(/outcome=failed/);
    await page.reload();
    await expect(statuses).toHaveCount(1);
    await page.getByTestId('automation-outcome-all').click();
    await expect(statuses).toHaveCount(2);
  } finally {
    await prisma.nudgeRule.deleteMany({ where: { orgId: org.id } });
    await prisma.automationRule.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
