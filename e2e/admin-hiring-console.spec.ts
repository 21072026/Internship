import { test, expect, type APIRequestContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAsFreshUser, signInViaApi } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { statusForStage, type ApplicationStage } from '../src/lib/applications';

// The hiring desk (#1874): four bounded queues of things waiting on the
// programme owner, plus header numbers, all computed from one tenant's rows.
// Each fixture row below has a twin that must NOT appear — a decided request,
// a recently-moved or terminal application, an offer outside the window, a
// role that is full or has someone in its funnel — so a count that is right
// for the wrong reason fails.

const PW = 'HiringDesk123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const ahead = (days: number) => new Date(Date.now() + days * DAY);
const emails = {
  admin: uniqueEmail('hiring-admin'),
  emptyAdmin: uniqueEmail('hiring-empty-admin'),
  company: uniqueEmail('hiring-company'),
  mentor: uniqueEmail('hiring-mentor'),
  m1: uniqueEmail('hiring-m1'),
  m2: uniqueEmail('hiring-m2'),
  m3: uniqueEmail('hiring-m3'),
  m4: uniqueEmail('hiring-m4'),
  m5: uniqueEmail('hiring-m5'),
  held: uniqueEmail('hiring-held'),
};
let org: { id: string };
let emptyOrg: { id: string };
let company: { id: string };
const u: Record<string, { id: string }> = {};
const ids: Record<string, string> = {};
let adminCtx: APIRequestContext;
let companyCtx: APIRequestContext;
let mentorCtx: APIRequestContext;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }, info) => {
  const hash = await bcrypt.hash(PW, 10);
  org = await prisma.organization.create({ data: { name: `Hiring Org ${stamp}`, slug: `hiring-${stamp}` }, select: { id: true } });
  emptyOrg = await prisma.organization.create({ data: { name: `Hiring Empty ${stamp}`, slug: `hiring-empty-${stamp}` }, select: { id: true } });
  company = await prisma.company.create({ data: { name: `Hiring Co ${stamp}`, orgId: org.id }, select: { id: true } });
  const mk = (email: string, role: 'ADMIN' | 'COMPANY' | 'MENTOR' | 'MENTEE', orgId = org.id, extra: Record<string, unknown> = {}) =>
    prisma.user.create({ data: { email, password: hash, role, orgId, fullName: `${email.split('@')[0]}`, skills: [], ...extra }, select: { id: true } });
  u.admin = await mk(emails.admin, 'ADMIN');
  u.emptyAdmin = await mk(emails.emptyAdmin, 'ADMIN', emptyOrg.id);
  u.company = await mk(emails.company, 'COMPANY', org.id, { companyId: company.id });
  u.mentor = await mk(emails.mentor, 'MENTOR', org.id, { mentorOnboardingSeenAt: new Date() });
  for (const k of ['m1', 'm2', 'm3'] as const) u[k] = await mk(emails[k], 'MENTEE');
  const relation = await prisma.mentorshipRelation.create({
    data: { orgId: org.id, companyId: company.id, mentorId: u.mentor.id, menteeId: u.m1.id, status: 'ACTIVE', pipelineStatus: 'APPLICATION_100' },
    select: { id: true },
  });
  ids.relation = relation.id;

  const req = (title: string, status: string, openings: number, filled = 0, createdAt = ago(3)) =>
    prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `${title} ${stamp}`, status, openings, filled, requiredSkills: [], createdAt }, select: { id: true } });
  ids.reqBusy = (await req('Busy role', 'OPEN', 2)).id;
  ids.reqEmpty = (await req('Empty role', 'OPEN', 2, 0, ago(9))).id;
  ids.reqFull = (await req('Full role', 'OPEN', 1, 1)).id;
  ids.reqDraft = (await req('Draft role', 'DRAFT', 1)).id;

  const app = async (menteeKey: string, requisitionId: string, stage: ApplicationStage, createdAt: Date, lastEvent: Date | null, decidedAt?: Date) => {
    const row = await prisma.application.create({
      data: {
        orgId: org.id, requisitionId, menteeId: u[menteeKey].id, companyId: company.id, stage, status: statusForStage(stage), createdAt,
        ...(decidedAt ? { decidedAt } : {}),
        events: { create: [{ fromStage: null, toStage: 'APPLIED', createdAt }, ...(lastEvent ? [{ fromStage: 'APPLIED', toStage: stage, createdAt: lastEvent }] : [])] },
      },
      select: { id: true },
    });
    return row.id;
  };
  ids.stalled = await app('m1', ids.reqBusy, 'SCREENING', ago(30), ago(20));
  ids.fresh = await app('m2', ids.reqBusy, 'SCREENING', ago(30), ago(2));
  ids.rejectedOld = await app('m3', ids.reqBusy, 'REJECTED', ago(40), ago(35), ago(35));
  ids.hired = await app('m3', ids.reqFull, 'HIRED', ago(40), ago(1), new Date());

  ids.irPending = (await prisma.interviewRequest.create({ data: { orgId: org.id, companyId: company.id, requisitionId: ids.reqBusy, menteeId: u.m1.id, status: 'PENDING', createdAt: ago(5) }, select: { id: true } })).id;
  ids.irApproved = (await prisma.interviewRequest.create({ data: { orgId: org.id, companyId: company.id, requisitionId: ids.reqBusy, menteeId: u.m2.id, status: 'APPROVED' }, select: { id: true } })).id;

  const panel = async (menteeKey: string, createdAt: Date, closedAt: Date | null) =>
    (await prisma.interviewPanel.create({ data: { orgId: org.id, subjectId: u[menteeKey].id, title: 'Round', createdAt, closedAt, members: { create: [{ userId: u.mentor.id }] } }, select: { id: true } })).id;
  ids.panelUndecided = await panel('m1', ago(6), ago(4));
  await panel('m1', ago(12), ago(10));
  await panel('m2', ago(9), ago(3));
  await panel('m3', ago(38), ago(36));

  // An interviewer has not scored: late once the interview is a day old, not before it took place.
  u.m4 = await mk(emails.m4, 'MENTEE');
  u.m5 = await mk(emails.m5, 'MENTEE');
  await app('m4', ids.reqBusy, 'INTERVIEW', ago(6), new Date());
  await app('m5', ids.reqBusy, 'INTERVIEW', ago(6), new Date());
  ids.panelUnscored = await panel('m4', ago(5), null);
  await prisma.interviewPanel.update({ where: { id: ids.panelUnscored }, data: { scheduledAt: ago(3) } });
  const upcoming = await panel('m5', ago(5), null);
  await prisma.interviewPanel.update({ where: { id: upcoming }, data: { scheduledAt: ahead(1) } });

  // Cancelled with people still on it: one waits for an answer, one has an offer.
  ids.reqClosed = (await req('Cancelled role', 'CANCELLED', 1)).id;
  await prisma.requisition.update({ where: { id: ids.reqClosed }, data: { closedAt: ago(8) } });
  ids.leftOpen = await app('m4', ids.reqClosed, 'SHORTLISTED', ago(30), ago(25));
  ids.leftOffer = await app('m5', ids.reqClosed, 'OFFER', ago(30), new Date());

  ids.contact = (await prisma.candidateOutreach.create({ data: { orgId: org.id, companyId: company.id, menteeId: u.m1.id, requestedById: u.company.id, createdAt: ago(2) }, select: { id: true } })).id;
  await prisma.candidateOutreach.create({ data: { orgId: org.id, companyId: company.id, menteeId: u.m2.id, requestedById: u.company.id, status: 'DECLINED' } });

  const offer = (status: string, extra: Record<string, unknown>) =>
    prisma.offer.create({ data: { orgId: org.id, relationId: relation.id, companyId: company.id, createdById: u.admin.id, position: `Engineer ${status}`, status, ...extra }, select: { id: true } });
  ids.offerSoon = (await offer('SENT', { sentAt: ago(1), expiresAt: ahead(3) })).id;
  ids.offerLater = (await offer('SENT', { sentAt: ago(1), expiresAt: ahead(10) })).id;
  await offer('ACCEPTED', { decidedAt: ago(10) });
  await offer('DECLINED', { decidedAt: ago(20) });
  await offer('ACCEPTED', { decidedAt: ago(200) }); // outside the 90-day window
  await offer('WITHDRAWN', { decidedAt: ago(5) }); // the programme's own decision: counts on neither side

  // Four hires: unanswered, answered, billed and undone.
  const hire = async (menteeKey: string, attribution: string | null, extra: Record<string, unknown> = {}) => {
    const pair = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, companyId: company.id, mentorId: u.mentor.id, menteeId: u[menteeKey].id, status: 'COMPLETED', pipelineStatus: 'HIRED_660', employmentAttribution: attribution },
      select: { id: true },
    });
    const row = await prisma.placement.create({
      data: { orgId: org.id, relationId: pair.id, menteeId: u[menteeKey].id, companyId: company.id, placedAt: ago(3), attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE', ...extra },
      select: { id: true },
    });
    return row.id;
  };
  ids.unstated = await hire('m2', null);
  await hire('m3', 'THROUGH_US');
  await hire('m3', null, { invoiceState: 'INVOICED' });
  await hire('m3', null, { reversedAt: ago(1) });

  const baseURL = info.project.use.baseURL;
  [adminCtx, companyCtx, mentorCtx] = await Promise.all([1, 2, 3].map(() => playwright.request.newContext({ baseURL })));
  expect((await signInViaApi(adminCtx, emails.admin, PW)).ok).toBe(true);
  expect((await signInViaApi(companyCtx, emails.company, PW)).ok).toBe(true);
  expect((await signInViaApi(mentorCtx, emails.mentor, PW)).ok).toBe(true);
});

test.afterAll(async () => {
  await Promise.all([adminCtx, companyCtx, mentorCtx].map((c) => c?.dispose()));
  await prisma.offer.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.interviewPanel.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.interviewRequest.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.application.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.requisition.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } }).catch(() => {});
  await prisma.company.deleteMany({ where: { orgId: org?.id } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: { in: [org?.id, emptyOrg?.id].filter(Boolean) } } }).catch(() => {});
});

test('only an ADMIN reaches the hiring desk', { tag: '@smoke' }, async ({ playwright }, info) => {
  expect((await companyCtx.get('/api/admin/hiring/queues')).status()).toBe(403);
  expect((await mentorCtx.get('/api/admin/hiring/queues')).status()).toBe(403);
  expect((await mentorCtx.get('/api/admin/hiring/queues?summary=1')).status()).toBe(403);
  const anon = await playwright.request.newContext({ baseURL: info.project.use.baseURL });
  expect((await anon.get('/api/admin/hiring/queues')).status()).toBe(401);
  await anon.dispose();
});

test('the four queues hold exactly what is waiting, and the header counts the tenant', async () => {
  const res = await adminCtx.get('/api/admin/hiring/queues');
  expect(res.status()).toBe(200);
  const body = await res.json();
  const idsOf = (q: string) => (body.queues[q].items as { id: string }[]).map((r) => r.id);

  expect(body.queues.awaitingDecision.total).toBe(1);
  expect(idsOf('awaitingDecision')).toEqual([ids.irPending]);
  expect(body.queues.awaitingDecision.items[0]).toMatchObject({ daysWaiting: 5, href: '/admin/interview-requests?status=PENDING' });

  // Approved, and nobody gave it a time.
  expect(body.queues.toSchedule.total).toBe(1);
  expect(body.queues.toSchedule.items[0]).toMatchObject({ id: ids.irApproved, href: '/admin/interview-requests?status=APPROVED' });
  // Not the older panel of the same candidate, not the one whose application was moved since, not the candidate with nothing open.
  expect(body.queues.panelsToDecide.items.map((p: { id: string }) => p.id)).toEqual([ids.panelUndecided]);
  expect(body.queues.panelsToDecide.items[0]).toMatchObject({ daysWaiting: 4, href: `/interviews/${ids.panelUndecided}` });

  expect(body.queues.scoresMissing.total).toBe(1);
  expect(body.queues.scoresMissing.items[0]).toMatchObject({ id: ids.panelUnscored, missing: 1, daysWaiting: 3, href: `/interviews/${ids.panelUnscored}` });
  const list = await (await adminCtx.get('/api/interview-panels?status=SCORES_MISSING')).json();
  expect(list.panels.map((p: { id: string }) => p.id)).toEqual([ids.panelUnscored]);

  // A company asked to write to somebody, and nobody answered yet; the declined one is answered.
  expect(body.queues.contactRequests.total).toBe(1);
  expect(body.queues.contactRequests.items[0]).toMatchObject({ id: ids.contact, daysWaiting: 2, href: `/admin/candidates/${u.m1.id}` });

  // The clock is the latest event: 20 days since the last move is stalled, 2 days is not; a terminal stage never is.
  expect(body.stallDays).toBe(14);
  expect(body.queues.stalledApplications.total).toBe(1);
  expect(idsOf('stalledApplications')).toEqual([ids.stalled]);
  expect(body.queues.stalledApplications.items[0]).toMatchObject({ stage: 'SCREENING', daysWaiting: 20, href: `/admin/candidates/${u.m1.id}` });

  expect(body.queues.offersExpiring.total).toBe(1);
  expect(idsOf('offersExpiring')).toEqual([ids.offerSoon]);
  expect(body.queues.emptyRoles.items[0].href).toBe(`/admin/requisitions/${body.queues.emptyRoles.items[0].id}`);
  expect(body.queues.offersExpiring.items[0].href).toBe('/admin/offers?status=SENT&expiringWithinDays=7');

  // Open with a seat left and nobody open in the funnel — not the busy one, not the full one, not the draft.
  expect(body.queues.emptyRoles.total).toBe(1);
  expect(idsOf('emptyRoles')).toEqual([ids.reqEmpty]);
  expect(body.queues.emptyRoles.items[0]).toMatchObject({ openings: 2, filled: 0, daysWaiting: 9 });

  // The role is listed once, and its applicant is not a stalled one as well.
  expect(body.queues.closedRoles).toMatchObject({ total: 1, items: [{ id: ids.reqClosed, leftOpen: 1, daysWaiting: 8, href: `/admin/requisitions/${ids.reqClosed}` }] });

  expect(body.header).toEqual({ openRoles: 3, hiresThisMonth: 1, offersOutstanding: 2, acceptanceRate: 50 });

  // Nobody said how the job was found, and nobody billed it.
  expect(body.queues.unstatedHires.total).toBe(1);
  expect(body.queues.unstatedHires.items[0]).toMatchObject({ id: ids.unstated, href: '/admin/placements?attribution=UNSTATED' });

  // The sidebar badge: the actionable queues.
  expect(await (await adminCtx.get('/api/admin/hiring/queues?summary=1')).json()).toEqual({ actionable: 6 });
});

test('the stall threshold is a setting', async () => {
  await prisma.setting.create({ data: { orgId: org.id, key: 'hiringStallDays', value: '1' } });
  try {
    const body = await (await adminCtx.get('/api/admin/hiring/queues')).json();
    expect(body.stallDays).toBe(1);
    expect((body.queues.stalledApplications.items as { id: string }[]).map((r) => r.id).sort()).toEqual([ids.stalled, ids.fresh].sort());
  } finally {
    await prisma.setting.deleteMany({ where: { orgId: org.id, key: 'hiringStallDays' } });
  }
});

test('the page shows each queue with its rows and links, and an empty tenant gets explicit empty states', async ({ page }) => {
  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/hiring');
  await expect(page.getByTestId('hiring-header-openRoles')).toHaveText('3');
  await expect(page.getByTestId('hiring-header-acceptanceRate')).toHaveText('50%');
  for (const [queue, id] of [
    ['awaitingDecision', ids.irPending], ['stalledApplications', ids.stalled], ['offersExpiring', ids.offerSoon], ['emptyRoles', ids.reqEmpty],
    ['unstatedHires', ids.unstated], ['toSchedule', ids.irApproved], ['panelsToDecide', ids.panelUndecided], ['scoresMissing', ids.panelUnscored], ['contactRequests', ids.contact], ['closedRoles', ids.reqClosed],
  ] as const) {
    await expect(page.getByTestId(`hiring-queue-${queue}-count`)).toHaveText('1');
    await expect(page.getByTestId(`hiring-queue-${queue}-row-${id}`)).toBeVisible();
  }
  await expect(page.getByTestId(`hiring-queue-stalledApplications-row-${ids.stalled}`).locator('a')).toHaveAttribute('href', `/admin/candidates/${u.m1.id}`);
  await expect(page.getByTestId('admin-hiring-badge')).toHaveText('6');
  const axe = await new AxeBuilder({ page }).include('[data-testid="admin-hiring"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  // The panel reminds whoever has not scored, once a day.
  await gotoSettled(page, `/interviews/${ids.panelUnscored}`);
  await page.getByTestId('panel-remind').click();
  await expect(page.getByText('Reminded: 1.')).toBeVisible();
  expect(await (await adminCtx.post(`/api/interview-panels/${ids.panelUnscored}/remind`)).json()).toEqual({ reminded: 0 });
  expect(await prisma.notification.findMany({ where: { userId: u.mentor.id, type: 'interview.scoreMissing' }, select: { link: true } })).toEqual([{ link: `/interviews/${ids.panelUnscored}` }]);
  expect((await mentorCtx.post(`/api/interview-panels/${ids.panelUnscored}/remind`)).status()).toBe(403);

  await signInAsFreshUser(page, emails.emptyAdmin, PW, '/admin');
  await gotoSettled(page, '/admin/hiring');
  for (const queue of ['awaitingDecision', 'stalledApplications', 'offersExpiring', 'emptyRoles']) {
    await expect(page.getByTestId(`hiring-queue-${queue}-empty`)).toBeVisible();
    await expect(page.getByTestId(`hiring-queue-${queue}-count`)).toHaveText('0');
  }
  for (const queue of ['unstatedHires', 'toSchedule', 'scoresMissing', 'panelsToDecide', 'contactRequests', 'closedRoles']) await expect(page.getByTestId(`hiring-queue-${queue}`)).toHaveCount(0);
  await expect(page.getByTestId('hiring-header-acceptanceRate')).toHaveText('No data yet');
  await expect(page.getByTestId('page-loading')).toHaveCount(0);
});

test('a closed role closes the applications nobody answered, and leaves the offer alone', async ({ page }) => {
  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/requisitions?status=CANCELLED');
  await expect(page.getByTestId(`requisition-left-open-${ids.reqClosed}`)).toHaveText('Still waiting: 1');
  await page.getByTestId(`requisition-details-${ids.reqClosed}`).click();
  await expect(page.getByTestId('closed-role-applications')).toContainText('1');
  await expect(page.getByTestId('closed-role-offers')).toBeVisible();
  await expect(page.getByTestId('closed-role-interviews')).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('[data-testid="closed-role-notice"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.getByTestId('closed-role-close').click();
  await acceptConfirmDialog(page);
  await expect(page.getByTestId('closed-role-applications')).toHaveCount(0);
  expect(await prisma.application.findUnique({ where: { id: ids.leftOpen }, select: { stage: true, status: true, dispositionCode: true } })).toEqual({ stage: 'REJECTED', status: 'REJECTED', dispositionCode: 'OTHER' });
  expect((await prisma.application.findUnique({ where: { id: ids.leftOffer }, select: { stage: true } }))?.stage).toBe('OFFER');

  // An open role says nothing of the kind.
  await gotoSettled(page, `/admin/requisitions/${ids.reqBusy}`);
  await expect(page.getByTestId('requisition-detail')).toBeVisible();
  await expect(page.getByTestId('closed-role-notice')).toHaveCount(0);
});

test('an offer that came to nothing waits for a new offer or a decision', async ({ page }) => {
  const pair = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId: u.m2.id }, select: { id: true } });
  const ended = await prisma.offer.create({
    data: { orgId: org.id, relationId: pair.id, companyId: company.id, requisitionId: ids.reqBusy, createdById: u.admin.id, position: 'Engineer', status: 'DECLINED', decidedAt: ago(1) },
    select: { id: true },
  });
  const queue = async () => (await (await adminCtx.get('/api/admin/hiring/queues')).json()).queues.offersEnded;
  const badge = async () => (await (await adminCtx.get('/api/admin/hiring/queues?summary=1')).json()).actionable as number;
  expect((await queue()).items).toMatchObject([{ id: ids.fresh, offerStatus: 'DECLINED', position: 'Engineer', daysWaiting: 1, href: `/admin/candidates/${u.m2.id}#offers` }]);
  const waiting = await badge();

  await signInAsFreshUser(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/hiring');
  await expect(page.getByTestId(`hiring-queue-offersEnded-row-${ids.fresh}`)).toContainText('Declined by the candidate');

  // A new draft is an answer on its way.
  const again = await prisma.offer.create({
    data: { orgId: org.id, relationId: pair.id, companyId: company.id, requisitionId: ids.reqBusy, createdById: u.admin.id, position: 'Engineer', status: 'DRAFT' },
    select: { id: true },
  });
  expect((await queue()).total).toBe(0);
  expect(await badge()).toBe(waiting - 1);
  // So is a stage moved after the offer ended.
  await prisma.offer.delete({ where: { id: again.id } });
  expect((await queue()).total).toBe(1);
  await prisma.applicationEvent.create({ data: { applicationId: ids.fresh, fromStage: 'SCREENING', toStage: 'SHORTLISTED' } });
  expect((await queue()).total).toBe(0);
  await prisma.offer.delete({ where: { id: ended.id } });
});

test('an interview held without a result, and an open role whose start day is over, wait on the desk', async () => {
  const queues = async () => (await (await adminCtx.get('/api/admin/hiring/queues')).json()).queues;
  const mentee = await prisma.user.create({ data: { email: emails.held, password: 'x', role: 'MENTEE', orgId: org.id, fullName: 'Held Candidate', skills: [] }, select: { id: true } });
  const pair = { orgId: org.id, companyId: company.id, requisitionId: ids.reqBusy, menteeId: mentee.id };
  const application = await prisma.application.create({ data: { ...pair, stage: 'INTERVIEW', status: 'ACTIVE', createdAt: ago(9), events: { create: { fromStage: 'SHORTLISTED', toStage: 'INTERVIEW', createdAt: ago(6) } } }, select: { id: true } });
  const interview = await prisma.interviewRequest.create({ data: { ...pair, status: 'SCHEDULED', scheduledAt: new Date(), createdAt: ago(7) }, select: { id: true } });
  // Today's interview still has a day; a later one means the talks go on.
  expect((await queues()).interviewsHeld.total).toBe(0);
  await prisma.interviewRequest.update({ where: { id: interview.id }, data: { scheduledAt: ago(3) } });
  expect((await queues()).interviewsHeld.items).toMatchObject([{ id: application.id, candidate: 'Held Candidate', daysWaiting: 3, href: `/admin/requisitions/${ids.reqBusy}` }]);
  await prisma.applicationEvent.create({ data: { applicationId: application.id, fromStage: 'INTERVIEW', toStage: 'OFFER' } });
  expect((await queues()).interviewsHeld.total).toBe(0);

  // A start day is a day: today's is not over.
  await prisma.requisition.update({ where: { id: ids.reqBusy }, data: { startDate: new Date(new Date().toISOString().slice(0, 10)) } });
  await prisma.requisition.update({ where: { id: ids.reqFull }, data: { startDate: ago(30) } });
  expect((await queues()).startPassed.total).toBe(0);
  await prisma.requisition.update({ where: { id: ids.reqBusy }, data: { startDate: ago(5) } });
  expect((await queues()).startPassed.items).toMatchObject([{ id: ids.reqBusy, href: `/admin/requisitions?search=${encodeURIComponent(`Busy role ${stamp}`)}` }]);
});
