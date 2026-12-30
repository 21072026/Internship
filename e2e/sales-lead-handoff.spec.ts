import crypto from 'crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { MARKETING_HOST, asHost, signInViaApi, signInAndSettle, gotoSettled } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';
import { countRoutedMails } from './helpers/notificationMail';
// Static import, not `await import()`: Playwright resolves the `@/…` alias when
// it transforms the spec's import graph, Node at runtime does not.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';
import { writeSetting } from '../src/lib/settingsWrite';

// Handing a lead to a colleague (#3672; refs #3657, #2578):
// POST /api/sales/leads/[id]/handoff, GET /api/sales/team and the board dialog.
//
// Pins the answers src/lib/leadHandoff.ts and src/lib/salesPoolGate.ts give
// today, code for code:
//   • the owner hands their own lead on — the owner and the follow-up change,
//     the new owner gets a `lead.handedOff` bell that opens /sales, and the
//     sender no longer lists it;
//   • not yours = 404 `missing` (same body as an id that does not exist), and
//     another org's lead is 404 for the org's own admin too;
//   • 400 `same_owner` / `invalid_recipient` / `invalid_date`;
//   • the MARKETING ORG_ADMIN may hand off any lead of the org;
//   • INTERNSHIP callers get 403 `vertical_unavailable`, a MENTEE or COMPANY
//     login a plain 403, on both routes.
// The rep's own probes against a colleague's and another org's lead id are
// rows of the role × endpoint matrix (MARKETING_MENTOR_ROWS, run by
// e2e/marketing-sales-surface.spec.ts) and are not repeated here.

test.describe.configure({ mode: 'serial' });

const PW = 'LeadHandoff123!';
const STAMP = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

const orgIds: string[] = [];
const emails: string[] = [];
const companyIds: string[] = [];
const ids: Record<string, string> = {};
const mail: Record<string, string> = {};

async function marketingOrg(label: string) {
  const org = await prisma.organization.create({
    data: { name: `Handoff ${label} ${STAMP}`, slug: `handoff-${label}-${STAMP}`, vertical: 'MARKETING' },
  });
  orgIds.push(org.id);
  const preset = defaultTemplateForVertical('MARKETING');
  if (!preset) throw new Error('MARKETING must provision a stage preset');
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(preset, 'en').stages.map((st) => ({
      orgId: org.id,
      key: st.key,
      label: st.label,
      order: st.order,
      isTerminal: st.isTerminal,
      isOffPath: st.isOffPath,
      color: st.color,
    })),
  });
  return org.id;
}

async function person(label: string, role: 'ADMIN' | 'MENTOR' | 'MENTEE' | 'COMPANY', orgId: string, extra: { companyId?: string; isActive?: boolean } = {}) {
  const email = uniqueEmail(`handoff-${label}-${STAMP}`);
  emails.push(email);
  const user = await seedUser(email, PW, role, `Handoff ${label} ${STAMP}`, orgId);
  if (extra.companyId || extra.isActive === false) {
    await prisma.user.update({
      where: { id: user.id },
      data: { ...(extra.companyId ? { companyId: extra.companyId } : {}), ...(extra.isActive === false ? { isActive: false } : {}) },
    });
  }
  ids[label] = user.id;
  mail[label] = email;
  return user.id;
}

/** A lead (MENTEE record) on `ownerId`'s book, in the record's first sales stage. */
async function lead(label: string, ownerId: string, orgId: string) {
  const menteeId = await person(`lead-${label}`, 'MENTEE', orgId);
  const rel = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: ownerId, menteeId, pipelineStatus: 'LEAD_QUALIFIED' },
  });
  ids[`rel-${label}`] = rel.id;
  return rel.id;
}

/** An API-only session for `label`, on the marketing host when `marketing`. */
async function jar(
  playwright: { request: { newContext: (o: { baseURL?: string; extraHTTPHeaders?: Record<string, string> }) => Promise<APIRequestContext> } },
  baseURL: string | undefined,
  label: string,
  marketing: boolean,
) {
  const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: marketing ? asHost(MARKETING_HOST) : {} });
  const res = await signInViaApi(ctx, mail[label], PW, { ...(marketing ? { host: MARKETING_HOST } : {}), headers: freshIp(`handoff-${label}`) });
  expect(res.error, `sign-in ${label}`).toBeNull();
  return ctx;
}

const handoffPath = (relationId: string) => `/api/sales/leads/${relationId}/handoff`;

async function owner(relationId: string) {
  return (await prisma.mentorshipRelation.findUnique({ where: { id: relationId }, select: { mentorId: true } }))?.mentorId;
}

test.beforeAll(async () => {
  const orgA = await marketingOrg('a');
  const orgB = await marketingOrg('b');
  const internship = await prisma.organization.create({
    data: { name: `Handoff INT ${STAMP}`, slug: `handoff-int-${STAMP}`, vertical: 'INTERNSHIP' },
  });
  orgIds.push(internship.id);
  ids.orgA = orgA;

  await person('rep1', 'MENTOR', orgA);
  await person('rep2', 'MENTOR', orgA);
  await person('rep3', 'MENTOR', orgA, { isActive: false });
  // Active when the UI dialog opens, deactivated while it is open.
  await person('rep4', 'MENTOR', orgA);
  await person('admin', 'ADMIN', orgA);
  // The org's sales dispatcher (#3656): may hand any lead of the org, but not
  // under impersonation's write rules — the case the lead page's button (#3657)
  // must not be offered in.
  await person('disp', 'MENTOR', orgA);
  await prisma.user.update({ where: { id: ids.disp }, data: { salesDispatcher: true } });
  await person('mentee', 'MENTEE', orgA);
  const account = await prisma.company.create({ data: { orgId: orgA, name: `Handoff Login Co ${STAMP}` } });
  companyIds.push(account.id);
  await person('company', 'COMPANY', orgA, { companyId: account.id });
  await person('foreignRep', 'MENTOR', orgB);
  await person('intMentor', 'MENTOR', internship.id);
  await person('intAdmin', 'ADMIN', internship.id);

  await lead('happy', ids.rep1, orgA);
  await lead('refusals', ids.rep1, orgA);
  await lead('ui', ids.rep1, orgA);
  await lead('page', ids.rep1, orgA);
  await lead('colleague', ids.rep2, orgA);
  await lead('adminMoves', ids.rep2, orgA);
  await lead('foreign', ids.foreignRep, orgB);
});

test.afterAll(async () => {
  const userIds = Object.entries(ids).filter(([k]) => !k.startsWith('rel-') && k !== 'orgA').map(([, v]) => v);
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
  await prisma.notificationDelivery.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
  await prisma.impersonationGrant.deleteMany({ where: { targetId: { in: userIds } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { targetId: { in: userIds } } }).catch(() => {});
  await prisma.activityLog.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
  for (const email of emails) await cleanupByEmail(email);
  await prisma.company.deleteMany({ where: { id: { in: companyIds } } }).catch(() => {});
  await prisma.pipelineStage.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  await prisma.$disconnect();
});

test('a lead that is not yours, or not your org’s, is a 404 that confirms nothing', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  test.slow();
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const admin = await jar(playwright, baseURL, 'admin', true);
  const body = { toUserId: ids.rep1, action: 'call' };

  // A colleague's lead, by its owner's colleague: `missing`, the very body a
  // made-up id gets — so a 404 is no oracle for "this id exists".
  const colleague = await rep1.post(handoffPath(ids['rel-colleague']), { data: body });
  expect(colleague.status()).toBe(404);
  const colleagueBody = await colleague.json();
  expect(colleagueBody).toEqual({ error: 'Hand-off refused', code: 'missing' });
  const madeUp = await rep1.post(handoffPath(`x${STAMP}missing`), { data: body });
  expect(madeUp.status()).toBe(404);
  expect(await madeUp.json()).toEqual(colleagueBody);

  // Another org's lead is out of reach of this org's admin as well, who may
  // otherwise hand off any lead of their own org.
  const foreign = await admin.post(handoffPath(ids['rel-foreign']), { data: { toUserId: ids.rep1, action: 'call' } });
  expect(foreign.status()).toBe(404);
  const foreignText = await foreign.text();
  expect(JSON.parse(foreignText)).toEqual({ error: 'Hand-off refused', code: 'missing' });
  expect(foreignText).not.toContain(ids['rel-foreign']);
  expect(foreignText).not.toContain(ids.foreignRep);

  expect(await owner(ids['rel-colleague'])).toBe(ids.rep2);
  expect(await owner(ids['rel-foreign'])).toBe(ids.foreignRep);
  await rep1.dispose();
  await admin.dispose();
});

test('only a MARKETING seller gets in: INTERNSHIP is vertical_unavailable, a lead or customer login a plain 403', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  test.slow();
  const callers: Array<{ label: string; marketing: boolean; code: string | undefined }> = [
    { label: 'intMentor', marketing: false, code: 'vertical_unavailable' },
    { label: 'intAdmin', marketing: false, code: 'vertical_unavailable' },
    { label: 'mentee', marketing: true, code: undefined },
    { label: 'company', marketing: true, code: undefined },
  ];
  for (const c of callers) {
    const ctx = await jar(playwright, baseURL, c.label, c.marketing);
    const team = await ctx.get('/api/sales/team');
    expect(team.status(), `${c.label} GET /api/sales/team`).toBe(403);
    expect((await team.json()).code, `${c.label} team code`).toBe(c.code);
    const handoff = await ctx.post(handoffPath(ids['rel-refusals']), { data: { toUserId: ids.rep2, action: 'call' } });
    expect(handoff.status(), `${c.label} POST handoff`).toBe(403);
    expect((await handoff.json()).code, `${c.label} handoff code`).toBe(c.code);
    await ctx.dispose();
  }
  expect(await owner(ids['rel-refusals'])).toBe(ids.rep1);
});

test('the team is the active ADMINs and MENTORs of the caller’s org, the caller marked', async ({ playwright, baseURL }) => {
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const res = await rep1.get('/api/sales/team');
  expect(res.status()).toBe(200);
  const members = (await res.json()).members as Array<{ id: string; self: boolean; fullName: string; avatarUrl: string | null }>;
  const byId = new Map(members.map((m) => [m.id, m]));
  for (const label of ['rep1', 'rep2', 'rep4', 'admin']) expect(byId.has(ids[label]), label).toBe(true);
  for (const label of ['rep3', 'mentee', 'company', 'foreignRep', 'intMentor']) expect(byId.has(ids[label]), label).toBe(false);
  expect(byId.get(ids.rep1)?.self).toBe(true);
  expect(byId.get(ids.rep2)?.self).toBe(false);
  // Names, avatars and the load counts (#3875, #3905), nothing else.
  expect(Object.keys(members[0]).sort()).toEqual(['acceptsHandoffs', 'avatarUrl', 'followUps', 'fullName', 'id', 'open', 'overdue', 'self']);
  await rep1.dispose();
});

test('the refusals before anything moves: same_owner, invalid_recipient, invalid_date', async ({ playwright, baseURL }) => {
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const path = handoffPath(ids['rel-refusals']);
  const cases: Array<{ data: Record<string, unknown>; code: string; why: string }> = [
    { data: { toUserId: ids.rep1, action: 'call' }, code: 'same_owner', why: 'the recipient already owns it' },
    { data: { toUserId: ids.rep3, action: 'call' }, code: 'invalid_recipient', why: 'the recipient is deactivated' },
    { data: { toUserId: ids.foreignRep, action: 'call' }, code: 'invalid_recipient', why: 'the recipient is another org’s rep' },
    { data: { toUserId: ids.mentee, action: 'call' }, code: 'invalid_recipient', why: 'the recipient is a lead, not a seller' },
    { data: { toUserId: ids.rep2, action: 'call', note: 'call them', dueOn: '2026-02-30' }, code: 'invalid_date', why: 'a day that does not exist' },
  ];
  for (const c of cases) {
    const res = await rep1.post(path, { data: c.data });
    expect(res.status(), c.why).toBe(400);
    expect((await res.json()).code, c.why).toBe(c.code);
  }
  const row = await prisma.mentorshipRelation.findUnique({ where: { id: ids['rel-refusals'] } });
  expect(row?.mentorId).toBe(ids.rep1);
  expect(row?.nextActionNote ?? null).toBeNull();
  expect(await prisma.notification.count({ where: { userId: ids.rep2, type: 'lead.handedOff' } })).toBe(0);
  await rep1.dispose();
});

test('the owner hands their lead on: owner and next step move, the recipient is told on /sales, the sender no longer lists it', async ({ playwright, baseURL }) => {
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const due = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const res = await rep1.post(handoffPath(ids['rel-happy']), {
    data: { toUserId: ids.rep2, action: 'call', note: 'ask about the pricing tier', dueOn: due },
  });
  expect(res.status()).toBe(200);
  const out = await res.json();
  // A record with no history is corrected in place: same id, new owner.
  expect(out).toEqual({ relationId: ids['rel-happy'], mode: 'corrected', toName: `Handoff rep2 ${STAMP}` });

  const row = await prisma.mentorshipRelation.findUnique({ where: { id: out.relationId } });
  expect(row?.mentorId).toBe(ids.rep2);
  expect(row?.nextActionNote).toBe('Call: ask about the pricing tier');
  expect(row?.nextActionAt?.toISOString().slice(0, 10)).toBe(due);

  const bell = await prisma.notification.findFirst({ where: { userId: ids.rep2, type: 'lead.handedOff' } });
  expect(bell?.link).toBe(`/sales/leads/${out.relationId}`);
  expect(bell?.link?.startsWith('/mentor')).toBe(false);
  // …and a mail (#3871), through the router: one e-mail delivery for the recipient.
  const handedOff = { userId: ids.rep2, eventKey: 'lead.handedOff' };
  expect(await prisma.notificationDelivery.count({ where: { ...handedOff, channel: 'email' } })).toBe(1);
  expect(await countRoutedMails(handedOff)).toBe(1);
  // The lead hears nothing about who works it.
  expect(await prisma.notification.count({ where: { userId: ids['lead-happy'] } })).toBe(0);

  const list = await rep1.get('/api/mentorship');
  expect(list.status()).toBe(200);
  const listed = ((await list.json()).relations ?? []) as Array<{ id: string }>;
  expect(listed.map((r) => r.id)).not.toContain(out.relationId);
  expect(listed.map((r) => r.id)).toContain(ids['rel-refusals']);
  await rep1.dispose();
});

test('the MARKETING org admin may hand off any lead of the org; its previous owner hears it left their book', async ({ playwright, baseURL }) => {
  const admin = await jar(playwright, baseURL, 'admin', true);
  const res = await admin.post(handoffPath(ids['rel-adminMoves']), { data: { toUserId: ids.rep1, action: 'demo', note: 'they asked for a demo' } });
  expect(res.status()).toBe(200);
  expect((await res.json()).relationId).toBe(ids['rel-adminMoves']);
  expect(await owner(ids['rel-adminMoves'])).toBe(ids.rep1);
  const told = await prisma.notification.findFirst({ where: { userId: ids.rep1, type: 'lead.handedOff' } });
  expect(told?.link).toBe(`/sales/leads/${ids['rel-adminMoves']}`);
  const away = await prisma.notification.findFirst({
    where: { userId: ids.rep2, type: { in: ['mentorship.assignmentCorrected', 'mentorship.reassignedAway'] } },
  });
  expect(away?.link).toBe('/sales');
  await admin.dispose();
});

// The strip above the columns and the button in every card need the team, which
// is a second request. When it answered after the cards, the board jumped down
// by the strip's height under the pointer and a drag grabbed the empty column.
for (const board of [
  { who: 'rep1', home: '/sales', path: '/sales/board' },
  { who: 'admin', home: '/admin', path: '/admin/board' },
]) {
  test(`a team that answers late does not move the cards on ${board.path}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, mail[board.who], PW, board.home);
    await page.route('**/api/sales/team', async (route) => {
      await new Promise((r) => setTimeout(r, 900));
      await route.continue();
    });
    await page.goto(board.path);
    const card = page.getByTestId('board-card').filter({ hasText: `Handoff lead-ui ${STAMP}` });
    await expect(card).toBeVisible({ timeout: 30_000 });
    const first = (await card.boundingBox())!;
    await expect(page.getByTestId('lead-handoff-strip')).toBeVisible({ timeout: 15_000 });
    const after = (await card.boundingBox())!;
    expect({ y: after.y, height: after.height }).toEqual({ y: first.y, height: first.height });
  });
}

test('the board dialog: a recipient deactivated while it is open is refused in place, then the hand-off goes through', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep1, PW, '/sales');
  await gotoSettled(page, '/sales/board');

  const card = page.getByTestId('board-card').filter({ hasText: `Handoff lead-ui ${STAMP}` });
  await expect(card).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByTestId('lead-handoff-strip')).toBeVisible();
  await card.getByTestId('board-card-handoff').click();
  const dialog = page.getByTestId('lead-handoff-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('lead-handoff-recipient').selectOption(ids.rep4);
  // A new step needs words, whatever the pick (#4102): the new owner reads why it came to them.
  await expect(dialog.getByTestId('lead-handoff-confirm')).toBeDisabled();
  await dialog.getByTestId('lead-handoff-note').fill('They asked to be called back');

  // The colleague leaves while the dialog is open.
  await prisma.user.update({ where: { id: ids.rep4 }, data: { isActive: false } });
  await dialog.getByTestId('lead-handoff-confirm').click();
  await expect(dialog.getByTestId('lead-handoff-error')).toBeVisible();
  expect(await owner(ids['rel-ui'])).toBe(ids.rep1);

  await dialog.getByTestId('lead-handoff-recipient').selectOption(ids.rep2);
  await dialog.getByTestId('lead-handoff-confirm').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => owner(ids['rel-ui'])).toBe(ids.rep2);
  await expect(page.getByTestId('board-card').filter({ hasText: `Handoff lead-ui ${STAMP}` })).toHaveCount(0);
});

test('the lead page hands the record over too (#3657): same dialog, then back to /sales', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep1, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids['rel-page']}`);

  await page.getByTestId('sales-lead-handoff').click();
  const dialog = page.getByTestId('lead-handoff-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('lead-handoff-recipient').selectOption(ids.rep2);
  await dialog.getByTestId('lead-handoff-note').fill('They asked to be called back');
  await dialog.getByTestId('lead-handoff-confirm').click();

  // The record left the rep's book: the page would 404, so the rep is back on /sales.
  await page.waitForURL((u) => u.pathname === '/sales', { timeout: 20_000 });
  await expect.poll(() => owner(ids['rel-page'])).toBe(ids.rep2);
  const moved = await prisma.mentorshipRelation.findFirst({
    where: { menteeId: ids['lead-page'], status: 'ACTIVE' },
    select: { mentorId: true, nextActionAt: true },
  });
  expect(moved?.mentorId).toBe(ids.rep2);
  expect(moved?.nextActionAt).not.toBeNull();
  // The new owner is told, through the same bell as the board's hand-off.
  await expect
    .poll(() => prisma.notification.count({ where: { userId: ids.rep2, type: 'lead.handedOff', link: `/sales/leads/${ids['rel-page']}` } }))
    .toBe(1);
});

// #3657 follow-up: the button is offered only to whom the hand-off route lets
// through — asked of the data on the server (canWriteSalesRecord, src/lib/salesBook.ts).
// The team view opens a colleague's lead page read-only: the page, never the button.
test('a colleague opening another rep’s lead page reads it, without the hand-off', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep2, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids['rel-refusals']}`);
  await expect(page.getByTestId('sales-lead-readonly')).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('sales-lead-handoff')).toHaveCount(0);
});

test('the dispatcher gets the button; the same dispatcher under impersonation, who may not write, does not', async ({ page }) => {
  test.slow();
  const path = `/sales/leads/${ids['rel-colleague']}`;
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));

  // Signed in as themselves: a colleague's lead, with the hand-off on it.
  await signInAndSettle(page, mail.disp, PW, '/sales');
  await gotoSettled(page, path);
  await expect(page.getByTestId('sales-lead-stage')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sales-lead-handoff')).toBeVisible({ timeout: 20_000 });
  await page.context().clearCookies();

  // The org admin looks over the dispatcher's shoulder (impersonation): the
  // page still reads, but a dispatcher's write under impersonation is refused
  // (dispatcherCovers), so no button is offered.
  await signInAndSettle(page, mail.admin, PW, '/admin');
  const start = await page.request.post('/api/admin/impersonate', { data: { targetUserId: ids.disp, reason: 'support' } });
  expect(start.ok(), await start.text()).toBe(true);
  const { grant } = await start.json();
  const csrf = await (await page.request.get('/api/auth/csrf')).json();
  await page.request.post('/api/auth/callback/impersonate', { form: { csrfToken: csrf.csrfToken, grant, json: 'true' }, maxRedirects: 0 });
  const session = await (await page.request.get('/api/auth/session')).json();
  expect(session?.user?.id).toBe(ids.disp);
  expect(session?.user?.impersonatorId).toBeTruthy();

  await gotoSettled(page, path);
  await expect(page.getByTestId('sales-lead-stage')).toBeVisible({ timeout: 20_000 });
  // The button would appear only after the client's team request returns, so
  // an immediate "count 0" proves nothing: let the page's requests finish first.
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('sales-lead-handoff')).toHaveCount(0);
  // …and the route agrees: the same session cannot hand it off either.
  const refused = await page.request.post(handoffPath(ids['rel-colleague']), { data: { toUserId: ids.rep1, action: 'call' } });
  expect(refused.status()).not.toBe(200);
  expect(await owner(ids['rel-colleague'])).toBe(ids.rep2);
});


test('a lead with history keeps its previous follow-up in the hand-off line, and the earlier period shows its follow-up history (#3870)', async ({ playwright, baseURL, page }) => {
  test.slow();
  // History (an interaction) makes the hand-off a transfer: a new record, which
  // carries no follow-up of its own — the line must still name the old one.
  const relId = await lead('history', ids.rep1, ids.orgA);
  const oldDue = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  await prisma.mentorshipRelation.update({ where: { id: relId }, data: { nextActionAt: oldDue, nextActionNote: `Send the offer ${STAMP}` } });
  await prisma.interactionLog.create({ data: { relationId: relId, date: new Date(), type: 'Meeting', subject: `Intro call ${STAMP}`, notes: 'Interested.' } });
  await prisma.followUpEvent.create({
    data: { relationId: relId, kind: 'ASSIGNED', toAt: oldDue, toNote: `Send the offer ${STAMP}`, actorId: ids.rep1, dedupeKey: `e2e-${STAMP}` },
  });

  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const res = await rep1.post(handoffPath(relId), { data: { toUserId: ids.rep2, action: 'call', note: 'confirm the date' } });
  expect(res.status()).toBe(200);
  const out = await res.json();
  expect(out.mode).toBe('transferred');
  await rep1.dispose();

  const line = await prisma.followUpEvent.findFirst({ where: { relationId: out.relationId, kind: 'HANDED_OFF' } });
  expect(line?.fromNote).toBe(`Send the offer ${STAMP}`);
  expect(line?.fromAt?.toISOString()).toBe(oldDue.toISOString());
  expect(line?.toNote).toBe('Call: confirm the date');

  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep2, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${out.relationId}`);
  const handed = page.getByTestId('sales-lead-interactions').getByTestId('sales-lead-system-headline').filter({ hasText: 'Handed over' });
  await expect(handed).toContainText(`Send the offer ${STAMP} → `);
  await expect(handed).toContainText('Call: confirm the date');

  const toggle = page.getByTestId('sales-lead-earlier-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const earlier = page.getByTestId('sales-lead-earlier-interactions');
  await expect(earlier).toContainText(`Intro call ${STAMP}`);
  await expect(earlier.getByTestId('sales-lead-system-row')).toContainText(`Send the offer ${STAMP}`);
});

test('the dialog shows who has the lead and its follow-up, and can hand it on with that follow-up kept (#3873)', async ({ playwright, baseURL, page }) => {
  test.slow();
  const relId = await lead('keep', ids.rep1, ids.orgA);
  const due = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
  due.setUTCHours(0, 0, 0, 0);
  await prisma.mentorshipRelation.update({ where: { id: relId }, data: { nextActionAt: due, nextActionNote: `Send the contract ${STAMP}` } });

  // The read answers like the write: the owner reads it, a colleague gets 404.
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const read = await rep1.get(handoffPath(relId));
  expect(read.status()).toBe(200);
  expect(await read.json()).toMatchObject({ ownerId: ids.rep1, ownerName: `Handoff rep1 ${STAMP}`, nextActionNote: `Send the contract ${STAMP}` });
  const rep2 = await jar(playwright, baseURL, 'rep2', true);
  expect((await rep2.get(handoffPath(relId))).status()).toBe(404);
  // Nothing to keep is refused before anything moves.
  const bare = await lead('keepBare', ids.rep1, ids.orgA);
  const refused = await rep1.post(handoffPath(bare), { data: { toUserId: ids.rep2, action: 'call', keepFollowUp: true } });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).code).toBe('no_follow_up');
  expect(await owner(bare)).toBe(ids.rep1);
  await rep1.dispose();
  await rep2.dispose();

  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep1, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);
  // #4232: without the lead's current state the hand-over waits; it must not
  // replace a follow-up the dialog could not show.
  let down = true;
  await page.route(new RegExp(`${handoffPath(relId)}$`), (route) =>
    down && route.request().method() === 'GET' ? route.abort() : route.continue());
  await page.getByTestId('sales-lead-handoff').click();
  const dialog = page.getByTestId('lead-handoff-dialog');
  await expect(dialog.getByTestId('lead-handoff-current-error')).toBeVisible();
  await dialog.getByTestId('lead-handoff-recipient').selectOption(ids.rep2);
  await dialog.getByTestId('lead-handoff-note').fill('A new step');
  await expect(dialog.getByTestId('lead-handoff-confirm')).toBeDisabled();
  down = false;
  await dialog.getByTestId('lead-handoff-current-error-retry').click();
  const current = dialog.getByTestId('lead-handoff-current');
  await expect(current).toContainText(`Currently with Handoff rep1 ${STAMP}`);
  await expect(current).toContainText(`Send the contract ${STAMP}`);

  await dialog.getByTestId('lead-handoff-recipient').selectOption(ids.rep2);
  await dialog.getByTestId('lead-handoff-follow-up-keep').check();
  await expect(dialog.getByTestId('lead-handoff-note')).toHaveCount(0);
  await dialog.getByTestId('lead-handoff-confirm').click();
  await page.waitForURL((u) => u.pathname === '/sales', { timeout: 20_000 });

  const moved = await prisma.mentorshipRelation.findFirst({
    where: { menteeId: ids['lead-keep'], status: 'ACTIVE' },
    select: { id: true, mentorId: true, nextActionAt: true, nextActionNote: true },
  });
  expect(moved?.mentorId).toBe(ids.rep2);
  expect(moved?.nextActionNote).toBe(`Send the contract ${STAMP}`);
  expect(moved?.nextActionAt?.toISOString()).toBe(due.toISOString());
  const line = await prisma.followUpEvent.findFirst({ where: { relationId: moved!.id, kind: 'HANDED_OFF' } });
  expect(line).toMatchObject({ fromNote: `Send the contract ${STAMP}`, toNote: `Send the contract ${STAMP}` });
});

test('the strip shows each person\'s load: open records for everyone, overdue and per-channel follow-ups to whoever reads the team (#3875, #3905, #4023)', async ({ playwright, baseURL, page }) => {
  test.slow();
  // One overdue call follow-up on rep2's book, and an e-mail one due next week.
  const late = await lead('late', ids.rep2, ids.orgA);
  await prisma.mentorshipRelation.update({ where: { id: late }, data: { nextActionAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), nextActionType: 'call' } });
  const mail2 = await lead('mail', ids.rep2, ids.orgA);
  await prisma.mentorshipRelation.update({ where: { id: mail2 }, data: { nextActionAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), nextActionType: 'email' } });
  const channelOf = async (id: string) => {
    const rows = await prisma.mentorshipRelation.findMany({
      where: { orgId: ids.orgA, mentorId: id, status: 'ACTIVE', nextActionAt: { not: null } },
      select: { nextActionType: true },
    });
    return {
      call: rows.filter((r) => r.nextActionType === 'call').length,
      email: rows.filter((r) => r.nextActionType === 'email').length,
      other: rows.filter((r) => r.nextActionType !== 'call' && r.nextActionType !== 'email').length,
    };
  };
  const startOfToday = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const openOf = (id: string) => prisma.mentorshipRelation.count({ where: { orgId: ids.orgA, mentorId: id, status: 'ACTIVE' } });
  const overdueOf = (id: string) =>
    prisma.mentorshipRelation.count({ where: { orgId: ids.orgA, mentorId: id, status: 'ACTIVE', nextActionAt: { lt: startOfToday } } });

  type Member = { id: string; open: number; overdue: number | null; followUps: { call: number; email: number; other: number } | null };
  const rep1 = await jar(playwright, baseURL, 'rep1', true);
  const asRep = ((await (await rep1.get('/api/sales/team')).json()).members as Member[]).find((m) => m.id === ids.rep2)!;
  expect(asRep.open).toBe(await openOf(ids.rep2));
  // A rep who reads the team sees the same load as the admin (#4023) …
  expect(asRep.overdue).toBe(await overdueOf(ids.rep2));
  expect(asRep.followUps).toEqual(await channelOf(ids.rep2));
  // … and, with the team read switched off, the open count only.
  await writeSetting('salesTeamBookForReps', 'false', ids.orgA);
  try {
    const closed = ((await (await rep1.get('/api/sales/team')).json()).members as Member[]).find((m) => m.id === ids.rep2)!;
    expect(closed.open).toBe(await openOf(ids.rep2));
    expect(closed.overdue).toBeNull();
    expect(closed.followUps).toBeNull();
  } finally {
    await writeSetting('salesTeamBookForReps', 'true', ids.orgA);
  }
  await rep1.dispose();

  const admin = await jar(playwright, baseURL, 'admin', true);
  const asAdmin = ((await (await admin.get('/api/sales/team')).json()).members as Member[]).find((m) => m.id === ids.rep2)!;
  expect(asAdmin.open).toBe(await openOf(ids.rep2));
  expect(asAdmin.overdue).toBe(await overdueOf(ids.rep2));
  expect(asAdmin.overdue).toBeGreaterThanOrEqual(1);
  const channels = await channelOf(ids.rep2);
  expect(asAdmin.followUps).toEqual(channels);
  expect(channels.call).toBeGreaterThanOrEqual(1);
  expect(channels.email).toBeGreaterThanOrEqual(1);
  await admin.dispose();

  // On the board (#3988): a badge with the open count; the rest opens on hover.
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, mail.rep1, PW, '/sales');
  await gotoSettled(page, '/sales/board');
  const openCount = await openOf(ids.rep2);
  await expect(page.getByTestId(`handoff-target-open-${ids.rep2}`)).toHaveText(String(openCount));
  // A rep sees the red dot and the split too (#4023), like the admin below.
  await expect(page.getByTestId(`handoff-target-overdue-${ids.rep2}`)).toHaveText(String(asRep.overdue));
  await expect(page.getByTestId(`handoff-target-load-detail-${ids.rep2}`)).toHaveCount(0);
  await page.getByTestId(`handoff-target-load-${ids.rep2}`).hover();
  await expect(page.getByTestId(`handoff-target-load-detail-${ids.rep2}`)).toContainText(`${asRep.overdue} overdue follow-ups`);
  await page.mouse.move(0, 0);

  // The admin's board: the red dot with the overdue count, and the split in the popover.
  await page.context().clearCookies();
  await signInAndSettle(page, mail.admin, PW, '/admin');
  await gotoSettled(page, '/admin/board');
  await expect(page.getByTestId(`handoff-target-overdue-${ids.rep2}`)).toHaveText(String(asAdmin.overdue));
  await page.getByTestId(`handoff-target-load-${ids.rep2}`).hover();
  const detail = page.getByTestId(`handoff-target-load-detail-${ids.rep2}`);
  await expect(detail).toContainText(`${asAdmin.overdue} overdue follow-ups`);
  await expect(detail).toContainText(`follow-ups: ${channels.call} call · ${channels.email} e-mail · ${channels.other} other`);
  // Escape folds it; keyboard focus opens it again.
  await page.mouse.move(0, 0);
  await expect(detail).toHaveCount(0);
  await page.getByTestId(`handoff-target-load-${ids.rep2}`).focus();
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);

  // The admin board's names filter it too (#3906): the owner filter follows the click.
  await page.getByTestId(`handoff-target-filter-${ids.rep2}`).click();
  await page.waitForURL((u) => u.searchParams.get('owners') === ids.rep2);
  await expect(page.getByTestId(`handoff-target-filter-${ids.rep2}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('board-card').filter({ hasText: `Handoff lead-late ${STAMP}` })).toHaveCount(1, { timeout: 20_000 });
  // Nobody else's card: the admin's own lead is not on the filtered board.
  const own = await lead('admin-own', ids.admin, ids.orgA);
  await page.reload();
  await expect(page.getByTestId('board-card').filter({ hasText: `Handoff lead-late ${STAMP}` })).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByTestId('board-card').filter({ hasText: `Handoff lead-admin-own ${STAMP}` })).toHaveCount(0);
  expect(own).toBeTruthy();
});
