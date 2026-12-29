import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, setOrgFeature } from './helpers/db';
import { signInViaApi } from './helpers/auth';
import { seedTwoTenants, type TenantActor, type TwoTenants } from './helpers/tenants';

/**
 * Routes that take an id and change or return one row, and that no other spec
 * calls directly. Each is asked twice: by somebody the row does not belong to,
 * who must be refused AND leave the row as it was, and by its owner, who must
 * succeed. Without the second half a typo in the path would pass as a refusal.
 *
 * No browser: every actor is a request context signed in through the
 * credentials provider.
 */

let tenants: TwoTenants;
const contexts: APIRequestContext[] = [];
let adminA: APIRequestContext;
let menteeA: APIRequestContext;
let adminB: APIRequestContext;
let mentorB: APIRequestContext;
let menteeB: APIRequestContext;

test.beforeAll(async ({ playwright }, info) => {
  tenants = await seedTwoTenants();
  const as = async (actor: TenantActor) => {
    const context = await playwright.request.newContext({ baseURL: info.project.use.baseURL });
    contexts.push(context);
    const signIn = await signInViaApi(context, actor.email, actor.password);
    expect(signIn, actor.email).toMatchObject({ ok: true, error: null });
    return context;
  };
  adminA = await as(tenants.orgA.admin);
  menteeA = await as(tenants.orgA.mentee);
  adminB = await as(tenants.orgB.admin);
  mentorB = await as(tenants.orgB.mentor);
  menteeB = await as(tenants.orgB.mentee);
});

test.afterAll(async () => {
  for (const context of contexts) await context.dispose();
  await tenants?.cleanup();
  await prisma.$disconnect();
});

test('a message reaction is for the thread, one per person, from the fixed set', { tag: '@smoke' }, async () => {
  const { mentor, relation } = tenants.orgB;
  const message = await prisma.message.create({
    data: { relationId: relation.id, senderId: mentor.id, body: 'Reaction boundary' },
  });
  const react = (who: APIRequestContext, emoji: string) =>
    who.post(`/api/messages/${message.id}/reactions`, { data: { emoji } });
  const mine = () => prisma.messageReaction.findMany({ where: { messageId: message.id }, select: { emoji: true, userId: true } });

  for (const outsider of [adminA, menteeA]) expect((await react(outsider, '👍')).status()).toBe(403);
  expect((await react(menteeB, '<b>x</b>')).status()).toBe(400);
  expect(await mine()).toEqual([]);

  const userId = tenants.orgB.mentee.id;
  expect(await (await react(menteeB, '👍')).json()).toEqual({ ok: true, active: true });
  // Another emoji replaces the first instead of adding to it.
  expect(await (await react(menteeB, '🎉')).json()).toEqual({ ok: true, active: true });
  expect(await mine()).toEqual([{ emoji: '🎉', userId }]);
  // The same one again takes it back.
  expect(await (await react(menteeB, '🎉')).json()).toEqual({ ok: true, active: false });
  expect(await mine()).toEqual([]);

  await prisma.message.update({ where: { id: message.id }, data: { deletedForEveryoneAt: new Date() } });
  expect((await react(menteeB, '👍')).status()).toBe(409);
});

test('a remembered device is forgotten by its owner only', { tag: '@smoke' }, async () => {
  const day = 24 * 60 * 60 * 1000;
  const device = await prisma.trustedDevice.create({
    data: {
      userId: tenants.orgB.mentee.id,
      tokenHash: `boundary-${Date.now()}-${tenants.orgB.org.id}`,
      expiresAt: new Date(Date.now() + day),
      absoluteExpiresAt: new Date(Date.now() + 2 * day),
    },
  });
  // Not even the admin of the same tenant, through this route.
  for (const other of [adminA, adminB, mentorB]) {
    expect((await other.delete(`/api/account/devices/${device.id}`)).status()).toBe(404);
  }
  expect((await prisma.trustedDevice.findUniqueOrThrow({ where: { id: device.id } })).revokedAt).toBeNull();

  expect((await menteeB.delete(`/api/account/devices/${device.id}`)).status()).toBe(200);
  const after = await prisma.trustedDevice.findUnique({ where: { id: device.id } });
  expect(after === null || after.revokedAt !== null).toBe(true);
});

test('a contact of another tenant is neither edited nor deleted', { tag: '@smoke' }, async () => {
  const { company, org } = tenants.orgB;
  const contact = await prisma.companyContact.create({
    data: { orgId: org.id, companyId: company.id, name: 'Before', email: `before-${Date.now()}@contacts.example` },
  });
  const path = (companyId: string) => `/api/companies/${companyId}/contacts/${contact.id}`;
  const data = { name: 'After', email: contact.email };

  // Through the contact's own company, and through one the caller does own.
  for (const companyId of [company.id, tenants.orgA.company.id]) {
    expect((await adminA.patch(path(companyId), { data })).status()).toBe(404);
    expect((await adminA.delete(path(companyId))).status()).toBe(404);
  }
  // The same tenant, without the role.
  expect((await mentorB.patch(path(company.id), { data })).status()).toBe(403);
  expect((await mentorB.delete(path(company.id))).status()).toBe(403);
  expect((await prisma.companyContact.findUniqueOrThrow({ where: { id: contact.id } })).name).toBe('Before');

  expect((await adminB.patch(path(company.id), { data })).status()).toBe(200);
  expect((await prisma.companyContact.findUniqueOrThrow({ where: { id: contact.id } })).name).toBe('After');
  expect((await adminB.delete(path(company.id))).status()).toBe(200);
  expect(await prisma.companyContact.findUnique({ where: { id: contact.id } })).toBeNull();
});

test('a file of a problem report opens for the admins of its tenant only', { tag: '@smoke' }, async () => {
  const report = (orgId: string, userId: string) =>
    prisma.supportReport.create({
      data: {
        orgId, userId, type: 'BUG', description: 'Boundary', url: '/portal', appVersion: 'test', env: 'test',
        userAgent: 'test', viewport: '1x1', contactAllowed: false,
        files: { create: [{ kind: 'SCREENSHOT', filename: 'shot.png', contentType: 'image/png', size: 4, data: Buffer.from('shot') }] },
      },
      include: { files: true },
    });
  const own = await report(tenants.orgB.org.id, tenants.orgB.mentee.id);
  const foreign = await report(tenants.orgA.org.id, tenants.orgA.mentee.id);
  const path = `/api/admin/support/reports/${own.id}/files/${own.files[0].id}`;
  try {
    expect((await adminA.get(path)).status()).toBe(404);
    // A foreign file id behind a report id the caller may read.
    expect((await adminB.get(`/api/admin/support/reports/${own.id}/files/${foreign.files[0].id}`)).status()).toBe(404);
    for (const member of [mentorB, menteeB]) expect((await member.get(path)).status()).toBe(403);

    const ok = await adminB.get(path);
    expect(ok.status()).toBe(200);
    expect(await ok.text()).toBe('shot');
    expect(ok.headers()['x-content-type-options']).toBe('nosniff');
    expect(ok.headers()['cache-control']).toBe('private, no-store');
  } finally {
    await prisma.supportReport.deleteMany({ where: { id: { in: [own.id, foreign.id] } } });
  }
});

test('a report subscription is edited and deleted inside its tenant only', { tag: '@smoke' }, async () => {
  await setOrgFeature(tenants.orgA.org.id, 'ADVANCED_ANALYTICS', true);
  await setOrgFeature(tenants.orgB.org.id, 'ADVANCED_ANALYTICS', true);
  const sub = await prisma.reportSubscription.create({
    data: {
      orgId: tenants.orgB.org.id, reportKey: 'pipeline-funnel', cadence: 'WEEKLY', dayOfWeek: 1, hour: 8,
      locale: 'en', format: 'EMAIL_SUMMARY', recipientUserId: tenants.orgB.admin.id, createdById: tenants.orgB.admin.id,
    },
  });
  const path = `/api/admin/report-subscriptions/${sub.id}`;

  expect((await adminA.patch(path, { data: { isActive: false } })).status()).toBe(404);
  expect((await adminA.delete(path)).status()).toBe(404);
  expect((await mentorB.delete(path)).status()).toBe(403);
  expect((await prisma.reportSubscription.findUniqueOrThrow({ where: { id: sub.id } })).isActive).toBe(true);

  // The recipient is fixed: a body that names another one changes nothing about it.
  const paused = await adminB.patch(path, { data: { isActive: false, recipientEmail: 'other@reports.example' } });
  expect(paused.status()).toBe(200);
  expect(await prisma.reportSubscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({
    isActive: false,
    recipientUserId: tenants.orgB.admin.id,
    recipientEmail: null,
  });
  expect((await adminB.delete(path)).status()).toBe(200);
  expect(await prisma.reportSubscription.findUnique({ where: { id: sub.id } })).toBeNull();
});

test('a group session is called off by its host, once', { tag: '@smoke' }, async () => {
  const event = await prisma.programEvent.create({
    data: {
      orgId: tenants.orgB.org.id, title: 'Boundary session', startsAt: new Date(Date.now() + 86_400_000),
      timeZone: 'Europe/Berlin', hostId: tenants.orgB.mentor.id, createdById: tenants.orgB.mentor.id, publishedAt: new Date(),
    },
  });
  try {
    const cancel = (who: APIRequestContext) => who.post(`/api/events/${event.id}/cancel`);
    for (const other of [adminA, menteeA, menteeB]) expect((await cancel(other)).status()).toBe(404);
    expect((await prisma.programEvent.findUniqueOrThrow({ where: { id: event.id } })).cancelledAt).toBeNull();

    expect((await cancel(mentorB)).status()).toBe(200);
    expect(await prisma.programEvent.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({
      cancelledById: tenants.orgB.mentor.id,
    });
    expect((await cancel(adminB)).status()).toBe(409);
  } finally {
    await prisma.programEvent.deleteMany({ where: { id: event.id } });
  }
});

test('a newsletter issue is mailed by its own tenant only, and a sent one is not mailed again', { tag: '@smoke' }, async () => {
  const issue = await prisma.newsletter.create({
    data: {
      orgId: tenants.orgB.org.id, subject: 'Boundary issue', createdById: tenants.orgB.admin.id,
      content: { en: { subject: 'Boundary issue', intro: 'Hello', sections: [] } },
    },
  });
  try {
    const send = (who: APIRequestContext, mode: 'now' | 'test') =>
      who.post(`/api/admin/newsletters/${issue.id}/send`, { data: { mode } });
    for (const mode of ['now', 'test'] as const) {
      expect((await send(adminA, mode)).status()).toBe(404);
      expect((await send(mentorB, mode)).status()).toBe(403);
    }
    const row = () => prisma.newsletter.findUniqueOrThrow({ where: { id: issue.id }, include: { sends: true } });
    expect(await row()).toMatchObject({ status: 'DRAFT', scheduledAt: null, sends: [] });

    await prisma.newsletter.update({ where: { id: issue.id }, data: { status: 'SENT', sentAt: new Date() } });
    expect((await send(adminB, 'now')).status()).toBe(409);
    expect((await row()).sends).toEqual([]);
  } finally {
    await prisma.newsletter.deleteMany({ where: { id: issue.id } });
  }
});

test('automation rules are reordered as one list, and only by their own tenant', { tag: '@smoke' }, async () => {
  const rule = (orgId: string, name: string, position: number) =>
    prisma.automationRule.create({
      data: { orgId, name, trigger: 'STAGE_ENTRY', stageKey: 'HIRED_660', conditions: [], actions: [], position },
    });
  const first = await rule(tenants.orgB.org.id, 'Order one', 0);
  const second = await rule(tenants.orgB.org.id, 'Order two', 1);
  const foreign = await rule(tenants.orgA.org.id, 'Foreign', 7);
  const reorder = (who: APIRequestContext, ids: string[]) => who.post('/api/admin/automations/reorder', { data: { ids } });
  const order = async () =>
    (await prisma.automationRule.findMany({ where: { id: { in: [first.id, second.id] } }, orderBy: { position: 'asc' } })).map((r) => r.id);

  expect((await reorder(menteeB, [second.id, first.id])).status()).toBe(403);
  expect((await reorder(adminA, [second.id, first.id])).status()).toBe(404);
  // One foreign id refuses the whole list: nothing of it is applied.
  expect((await reorder(adminB, [second.id, first.id, foreign.id])).status()).toBe(404);
  expect((await reorder(adminB, [second.id, second.id])).status()).toBe(400);
  expect(await order()).toEqual([first.id, second.id]);

  expect((await reorder(adminB, [second.id, first.id])).status()).toBe(200);
  expect(await order()).toEqual([second.id, first.id]);
  expect((await prisma.automationRule.findUniqueOrThrow({ where: { id: foreign.id } })).position).toBe(7);
});

test('the bench is written to again once, with consent, inside its tenant', { tag: '@smoke' }, async () => {
  const due = { participantState: 'BENCHED', reEngageAt: new Date(Date.now() - 60_000), reEngageNotifiedAt: null };
  const { mentee: ours, mentor: noConsent } = tenants.orgB;
  const { mentee: theirs } = tenants.orgA;
  for (const { id } of [ours, noConsent, theirs]) await prisma.user.update({ where: { id }, data: due });
  for (const { id } of [ours, theirs]) {
    await prisma.userConsent.create({ data: { userId: id, type: 'RE_ENGAGEMENT_POOL', grantedAt: new Date() } });
  }
  const told = async (id: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { id }, select: { reEngageNotifiedAt: true } })).reEngageNotifiedAt !== null;
  const reinvite = (who: APIRequestContext) => who.post('/api/admin/users/bench/reinvite');
  try {
    expect((await reinvite(mentorB)).status()).toBe(403);
    expect(await told(ours.id)).toBe(false);

    expect(await (await reinvite(adminB)).json()).toEqual({ checked: 1, reminded: 1 });
    expect([await told(ours.id), await told(noConsent.id), await told(theirs.id)]).toEqual([true, false, false]);
    // A second click writes to nobody.
    expect(await (await reinvite(adminB)).json()).toEqual({ checked: 0, reminded: 0 });
  } finally {
    await prisma.userConsent.deleteMany({ where: { userId: { in: [ours.id, theirs.id] }, type: 'RE_ENGAGEMENT_POOL' } });
    await prisma.user.updateMany({
      where: { id: { in: [ours.id, noConsent.id, theirs.id] } },
      data: { participantState: 'ACTIVE', reEngageAt: null, reEngageNotifiedAt: null },
    });
  }
});

test('the newsletter switch keeps the other preferences and reports what will really be sent', async () => {
  const { id } = tenants.orgB.mentee;
  await prisma.user.update({ where: { id }, data: { emailNotifications: true, notificationPrefs: { deadlines: false } } });
  const set = async (subscribed: unknown) => menteeB.put('/api/newsletter/subscription', { data: { subscribed } });
  const prefs = async () => (await prisma.user.findUniqueOrThrow({ where: { id } })).notificationPrefs;

  expect((await set('yes')).status()).toBe(400);
  expect(await (await set(false)).json()).toEqual({ ok: true, subscribed: false });
  expect(await prefs()).toEqual({ deadlines: false, newsletter: false });
  expect(await (await set(true)).json()).toEqual({ ok: true, subscribed: true });
  expect(await prefs()).toEqual({ deadlines: false, newsletter: true });

  // With all e-mail off, "on" would be a promise nothing keeps.
  await prisma.user.update({ where: { id }, data: { emailNotifications: false } });
  expect(await (await set(true)).json()).toEqual({ ok: true, subscribed: false });
  await prisma.user.update({ where: { id }, data: { emailNotifications: true } });
});
