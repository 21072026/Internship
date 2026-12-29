import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';
import { writeSetting } from '../src/lib/settingsWrite';

/**
 * A free note on a sales record (#3978): POST /api/sales/leads/[id]/notes.
 *
 * The owner, and anyone who owned the lead before and handed it on (a
 * HANDED_OFF line naming them, or an earlier period of the chain), may add one;
 * a teammate who merely reads the record gets the same 404 as a missing id. A
 * note is one NOTE line in the history with its author — never an
 * InteractionLog row, so never a contact. A colleague's note rings the owner;
 * the owner's own does not. A double click is one note.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run.
 */

const PW = 'LeadNotes3978!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const host = asHost(MARKETING_HOST);
const emails: Record<string, string> = {};
const ids: Record<string, string> = {};
let orgId = '';
let otherOrgId = '';
const contexts: APIRequestContext[] = [];

test.describe.configure({ mode: 'serial' });
test.use({ locale: 'en-GB' });

type RequestFactory = { request: { newContext: (o: { baseURL?: string; extraHTTPHeaders?: Record<string, string> }) => Promise<APIRequestContext> } };

async function as(playwright: RequestFactory, baseURL: string | undefined, who: string) {
  const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: host });
  contexts.push(ctx);
  const res = await signInViaApi(ctx, emails[who], PW, { host: MARKETING_HOST, headers: freshIp(`lead-notes-${who}`) });
  expect(res.error, `sign-in ${who}`).toBeNull();
  return ctx;
}

const note = (ctx: APIRequestContext, relationId: string, text: unknown) =>
  ctx.post(`/api/sales/leads/${relationId}/notes`, { headers: host, data: { text } });

async function person(key: string, role: 'MENTOR' | 'ADMIN', org: string) {
  emails[key] = uniqueEmail(`ln-${key}-${STAMP}`);
  ids[key] = (await seedUser(emails[key], PW, role, `LN ${key} ${STAMP}`, org)).id;
}

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Notes ${STAMP}`, slug: `ln-${STAMP}`, vertical: 'MARKETING' } })).id;
  otherOrgId = (await prisma.organization.create({ data: { name: `Acme Other ${STAMP}`, slug: `ln-o-${STAMP}`, vertical: 'MARKETING' } })).id;
  for (const o of [orgId, otherOrgId]) {
    await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: o })) });
  }
  await person('owner', 'MENTOR', orgId);
  await person('handedFrom', 'MENTOR', orgId); // handed it to the owner in place
  await person('earlier', 'MENTOR', orgId); // owned an earlier period of the chain
  await person('teammate', 'MENTOR', orgId); // reads the team book, never owned it
  await person('foreign', 'ADMIN', otherOrgId);
  await person('admin', 'ADMIN', orgId); // a note may be sent to them (#3996)
  const lead = await prisma.user.create({
    data: { orgId, email: `ln-lead-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: `Contact LN ${STAMP}`, skills: [] },
  });
  const earlierRel = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: ids.earlier, menteeId: lead.id, status: 'COMPLETED', pipelineStatus: 'LEAD_CONTACTED', completedAt: new Date() },
  });
  ids.rel = (await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: ids.owner, menteeId: lead.id, pipelineStatus: 'LEAD_CONTACTED', previousRelationId: earlierRel.id },
  })).id;
  await prisma.followUpEvent.create({
    data: { relationId: ids.rel, kind: 'HANDED_OFF', fromUserId: ids.handedFrom, toUserId: ids.owner, actorId: ids.handedFrom, dedupeKey: `seed-${STAMP}` },
  });
});

test.afterAll(async () => {
  for (const ctx of contexts) await ctx.dispose();
  await writeSetting('salesTeamBookForReps', 'true', orgId).catch(() => {});
  for (const o of [orgId, otherOrgId]) {
    await prisma.followUpEvent.deleteMany({ where: { relation: { orgId: o } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: o } }).catch(() => {});
    await prisma.user.deleteMany({ where: { orgId: o, role: 'MENTEE' } }).catch(() => {});
  }
  for (const e of Object.values(emails)) await cleanupByEmail(e);
  for (const o of [orgId, otherOrgId]) {
    await prisma.pipelineStage.deleteMany({ where: { orgId: o } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: o } }).catch(() => {});
  }
  await prisma.$disconnect();
});

const notesOn = () => prisma.followUpEvent.findMany({ where: { relationId: ids.rel, kind: 'NOTE' }, orderBy: { createdAt: 'asc' } });
const bells = () => prisma.notification.count({ where: { userId: ids.owner, type: 'lead.noteAdded' } });

test('who may note a lead, and what a note is (never a contact)', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  const owner = await as(playwright, baseURL, 'owner');

  // The owner's own note: saved, nobody rung; a double click is one note.
  const [a, b] = await Promise.all([note(owner, ids.rel, '  Budget approved  '), note(owner, ids.rel, 'Budget approved')]);
  expect([a.status(), b.status()]).toEqual([201, 201]);
  expect((await a.json()).notified).toBe(false);
  expect((await notesOn()).map((n) => [n.toNote, n.actorId])).toEqual([['Budget approved', ids.owner]]);
  expect(await bells()).toBe(0);
  // Not a contact: no InteractionLog row.
  expect(await prisma.interactionLog.count({ where: { relationId: ids.rel } })).toBe(0);

  // The colleague who handed it over: saved, and the owner hears it.
  const handedFrom = await as(playwright, baseURL, 'handedFrom');
  const fromRes = await note(handedFrom, ids.rel, 'They called me back: offer next week');
  expect(fromRes.status()).toBe(201);
  expect((await fromRes.json()).notified).toBe(true);
  await expect.poll(bells).toBe(1);
  const bell = await prisma.notification.findFirstOrThrow({ where: { userId: ids.owner, type: 'lead.noteAdded' } });
  expect(bell.link).toBe(`/sales/leads/${ids.rel}`);

  // The owner of an earlier period of the same lead may too.
  const earlier = await as(playwright, baseURL, 'earlier');
  expect((await note(earlier, ids.rel, 'Prefers e-mail')).status()).toBe(201);

  // A teammate who only reads it, and another org: the 404 of a missing id.
  const teammate = await as(playwright, baseURL, 'teammate');
  const refused = await note(teammate, ids.rel, 'Not mine');
  expect(refused.status()).toBe(404);
  expect((await refused.json()).code).toBe('missing');
  const foreign = await as(playwright, baseURL, 'foreign');
  expect((await note(foreign, ids.rel, 'Elsewhere')).status()).toBe(404);
  expect((await note(owner, 'no-such-id', 'x')).status()).toBe(404);

  // The shape: empty and too long are refused.
  expect((await (await note(owner, ids.rel, '   ')).json()).code).toBe('empty');
  const long = await note(owner, ids.rel, 'x'.repeat(281));
  expect(long.status()).toBe(400);
  expect((await long.json()).code).toBe('too_long');

  expect((await notesOn()).map((n) => n.actorId)).toEqual([ids.owner, ids.handedFrom, ids.earlier]);
  // The record itself is untouched: same owner, no follow-up.
  const rel = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { mentorId: true, nextActionAt: true } });
  expect(rel).toEqual({ mentorId: ids.owner, nextActionAt: null });
});

test('the previous owner adds a note on the lead page and reads it in the history', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.handedFrom, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  // The note is a card of its own in the right column (#4049), not a link under the interactions.
  const noteCard = page.getByTestId('sales-lead-note-card');
  await expect(noteCard).toBeVisible();
  await expect(page.getByTestId('sales-lead-interactions-card').getByTestId('sales-lead-note-open')).toHaveCount(0);
  await noteCard.getByTestId('sales-lead-note-open').click();
  const text = `New contact person since today ${STAMP}`;
  await page.getByTestId('sales-lead-note-input').fill(text);
  await expect(page.getByTestId('sales-lead-note-count')).toContainText(`${text.length}/280`);
  await page.getByTestId('sales-lead-note-save').click();
  await expect(page.getByTestId('sales-lead-note-text').filter({ hasText: text })).toBeVisible({ timeout: 15_000 });
  // The colleague's own earlier note is in the history too, with its author.
  await expect(page.getByTestId('sales-lead-note-row').filter({ hasText: 'They called me back' })).toContainText(`LN handedFrom ${STAMP}`);

  // A teammate who only reads the record is offered no note.
  await page.context().clearCookies();
  await signInAndSettle(page, emails.teammate, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  await expect(page.getByTestId('sales-lead-interactions-card')).toBeVisible();
  await expect(page.getByTestId('sales-lead-note-open')).toHaveCount(0);
  await expect(page.getByTestId('sales-lead-note-card')).toHaveCount(0);
});

const sendNote = (ctx: APIRequestContext, relationId: string, text: string, notifyUserId: string | null) =>
  ctx.post(`/api/sales/leads/${relationId}/notes`, { headers: host, data: { text, notifyUserId } });
const bellsFor = (userId: string) => prisma.notification.count({ where: { userId, type: 'lead.noteAdded' } });

test('the author may send a note to one colleague who can open the lead (#3996)', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  const owner = await as(playwright, baseURL, 'owner');
  const before = { teammate: await bellsFor(ids.teammate), admin: await bellsFor(ids.admin), owner: await bellsFor(ids.owner) };

  // The owner's own note, sent to a teammate: the teammate hears it, the owner does not.
  const sent = await sendNote(owner, ids.rel, `Customer wants an e-mail ${STAMP}`, ids.teammate);
  expect(sent.status()).toBe(201);
  expect((await sent.json()).notified).toBe(true);
  await expect.poll(() => bellsFor(ids.teammate)).toBe(before.teammate + 1);
  expect(await bellsFor(ids.owner)).toBe(before.owner);
  const row = await prisma.followUpEvent.findFirstOrThrow({ where: { relationId: ids.rel, kind: 'NOTE', toNote: `Customer wants an e-mail ${STAMP}` } });
  expect(row.toUserId).toBe(ids.teammate);

  // Not to yourself, not to another org, not to an unknown id — and nothing is written.
  for (const target of [ids.owner, ids.foreign, 'no-such-user']) {
    const refused = await sendNote(owner, ids.rel, `Refused ${target} ${STAMP}`, target);
    expect(refused.status(), target).toBe(400);
    expect((await refused.json()).code).toBe('invalid_recipient');
  }
  expect(await prisma.followUpEvent.count({ where: { relationId: ids.rel, toNote: { startsWith: 'Refused' } } })).toBe(0);

  // A colleague's note sent to the owner rings the owner once, not twice.
  const handedFrom = await as(playwright, baseURL, 'handedFrom');
  expect((await sendNote(handedFrom, ids.rel, `For the owner ${STAMP}`, ids.owner)).status()).toBe(201);
  await expect.poll(() => bellsFor(ids.owner)).toBe(before.owner + 1);

  // Team read off: a rep cannot open the lead, so cannot be sent it; an admin still can.
  await writeSetting('salesTeamBookForReps', 'false', orgId);
  try {
    expect((await sendNote(owner, ids.rel, `Team read off ${STAMP}`, ids.teammate)).status()).toBe(400);
    expect((await sendNote(owner, ids.rel, `To the admin ${STAMP}`, ids.admin)).status()).toBe(201);
    await expect.poll(() => bellsFor(ids.admin)).toBe(before.admin + 1);
  } finally {
    await writeSetting('salesTeamBookForReps', 'true', orgId);
  }
  // Still never a contact.
  expect(await prisma.interactionLog.count({ where: { relationId: ids.rel } })).toBe(0);
});

test('the colleague a note was sent to reads it: once on top, then in the history (#4065)', async ({ page, playwright, baseURL }) => {
  // The teammate only reads this record (team read on) — neither owner nor previous owner.
  const owner = await as(playwright, baseURL, 'owner');
  const text = `Only for the teammate ${STAMP}`;
  expect((await sendNote(owner, ids.rel, text, ids.teammate)).status()).toBe(201);
  const other = `Owner working note ${STAMP}`;
  expect((await note(owner, ids.rel, other)).status()).toBe(201);

  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.teammate, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  await expect(page.getByTestId('sales-lead-readonly')).toBeVisible();
  // First visit: the box on top carries the note and who sent it.
  const box = page.getByTestId('sales-lead-notes-for-you');
  await expect(box).toBeVisible();
  await expect(box.getByTestId('sales-lead-note-for-you').filter({ hasText: text })).toContainText(`LN owner ${STAMP}`);
  // The history shows the notes sent to this reader, never the owner's own.
  await expect(page.getByTestId('sales-lead-note-row').filter({ hasText: text })).toBeVisible();
  await expect(page.getByTestId('sales-lead-note-row').filter({ hasText: other })).toHaveCount(0);
  // Still a reader: no note card of their own.
  await expect(page.getByTestId('sales-lead-note-card')).toHaveCount(0);
  const row = await prisma.followUpEvent.findFirstOrThrow({ where: { relationId: ids.rel, toNote: text } });
  expect(row.toSeenAt).not.toBeNull();

  // Second visit: no box, the note stays in the history.
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  await expect(page.getByTestId('sales-lead-note-row').filter({ hasText: text })).toBeVisible();
  await expect(page.getByTestId('sales-lead-notes-for-you')).toHaveCount(0);
});

test('the owner picks a colleague on the lead page and the history says who it went to (#3996)', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.owner, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  await page.getByTestId('sales-lead-note-open').click();
  const select = page.getByTestId('sales-lead-note-notify');
  // The owner is not offered to themself; the other org never.
  await expect(select.locator(`option[value="${ids.owner}"]`)).toHaveCount(0);
  await expect(select.locator(`option[value="${ids.foreign}"]`)).toHaveCount(0);
  const text = `Please send them the offer ${STAMP}`;
  await page.getByTestId('sales-lead-note-input').fill(text);
  await select.selectOption(ids.admin);
  await page.getByTestId('sales-lead-note-save').click();
  const row = page.getByTestId('sales-lead-note-row').filter({ hasText: text });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText(`LN owner ${STAMP} → LN admin ${STAMP}`);
});

test('the follow-up form lets a colleague know, with a note about that follow-up (#4051)', async ({ page, playwright, baseURL }) => {
  test.slow();
  // The API: the follow-up the note is about rides along, checked for shape.
  const owner = await as(playwright, baseURL, 'owner');
  const badDay = await owner.post(`/api/sales/leads/${ids.rel}/notes`, { data: { text: `Bad day ${STAMP}`, notifyUserId: ids.teammate, followUp: { date: '12/24/2026' } } });
  expect(badDay.status()).toBe(400);
  expect(await prisma.followUpEvent.count({ where: { relationId: ids.rel, toNote: `Bad day ${STAMP}` } })).toBe(0);

  const before = await bellsFor(ids.teammate);
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.owner, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  const panel = page.getByTestId('follow-up-panel');
  await panel.getByTestId('follow-up-add').click();
  await panel.getByTestId('follow-up-quick-3').click();
  await panel.getByTestId('follow-up-notify-toggle').check();
  const who = panel.getByTestId('follow-up-notify-who');
  // Never the owner themself, never another org.
  await expect(who.locator(`option[value="${ids.owner}"]`)).toHaveCount(0);
  await expect(who.locator(`option[value="${ids.foreign}"]`)).toHaveCount(0);

  // Ticked but nobody chosen: refused before anything is saved.
  await panel.getByTestId('follow-up-save').click();
  await expect(panel.getByTestId('follow-up-form')).toContainText('Choose who to let know');
  expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { nextActionAt: true } })).nextActionAt).toBeNull();

  await who.selectOption(ids.teammate);
  const text = `Call them before noon, they asked for you ${STAMP}`;
  await panel.getByTestId('follow-up-notify-note').fill(text);
  await panel.getByTestId('follow-up-save').click();
  await expect(page.getByText(`Follow-up saved; LN teammate ${STAMP} was told.`)).toBeVisible();

  // The follow-up is set, the note is in the history addressed to the teammate, and the teammate hears it.
  await expect.poll(async () => (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { nextActionAt: true } })).nextActionAt).not.toBeNull();
  const row = await prisma.followUpEvent.findFirstOrThrow({ where: { relationId: ids.rel, kind: 'NOTE', toNote: text } });
  expect(row.toUserId).toBe(ids.teammate);
  await expect.poll(() => bellsFor(ids.teammate)).toBe(before + 1);
  // Never a contact.
  expect(await prisma.interactionLog.count({ where: { relationId: ids.rel } })).toBe(0);
});

test('an interaction never replaces the follow-up silently: keep, complete-and-set, or change it (#4052)', async ({ page }) => {
  test.slow();
  // The previous test left a follow-up on the record.
  const startAt = (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { nextActionAt: true } })).nextActionAt;
  expect(startAt).not.toBeNull();
  const relRow = () => prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { nextActionAt: true, nextActionNote: true } });
  const events = (kind: string) => prisma.followUpEvent.count({ where: { relationId: ids.rel, kind } });
  const logs = () => prisma.interactionLog.count({ where: { relationId: ids.rel } });
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.owner, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  const form = page.locator('form').filter({ has: page.getByTestId('interaction-form-date') });
  const logOne = async (text: string) => {
    await form.getByPlaceholder(/notes/i).fill(text);
    await form.getByRole('button', { name: /log interaction/i }).click();
  };

  // The first "n" on a fresh page may come before its key listener is attached.
  const openForm = () =>
    expect(async () => {
      if ((await form.count()) === 0) await page.keyboard.press('n');
      await expect(form).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

  // 1. The current follow-up is shown and kept by default.
  let before = await logs();
  await openForm();
  await expect(form.getByTestId('interaction-next-current')).toBeVisible();
  await expect(form.getByTestId('interaction-next-toggle')).toHaveCount(0);
  await expect(form.getByTestId('interaction-next-mode-keep')).toBeChecked();
  await logOne(`Quick update, nothing changes ${STAMP}`);
  await expect.poll(logs).toBe(before + 1);
  // The row is in the DB before the response reaches the page, and the response
  // closes the form: an "n" pressed in between opens a draft that close() then
  // shuts again. Wait for the save to land in the page first.
  await expect(form).toHaveCount(0);
  expect((await relRow()).nextActionAt?.getTime()).toBe(startAt!.getTime());

  // 2. "This interaction completed it": closed as COMPLETED, then the next one is set — with a colleague told.
  before = await logs();
  const completedBefore = await events('COMPLETED');
  const bellsBefore = await bellsFor(ids.teammate);
  await page.keyboard.press('n');
  await form.getByTestId('interaction-next-mode-complete').check();
  await form.getByTestId('interaction-next-action-meeting').check({ force: true });
  await form.getByTestId('interaction-next-quick-7').click();
  await form.getByTestId('interaction-next-notify-toggle').check();
  // Nobody chosen: nothing at all is saved.
  await logOne(`Reached them, they want a demo ${STAMP}`);
  await expect(form.getByRole('alert')).toContainText('Choose who to let know');
  expect(await logs()).toBe(before);
  await form.getByTestId('interaction-next-notify-who').selectOption(ids.teammate);
  const text = `Demo is booked, please join ${STAMP}`;
  await form.getByTestId('interaction-next-notify-note').fill(text);
  await form.getByRole('button', { name: /log interaction/i }).click();
  await expect(page.getByText(`Interaction and next follow-up saved; LN teammate ${STAMP} was told.`)).toBeVisible();
  await expect.poll(logs).toBe(before + 1);
  await expect.poll(() => events('COMPLETED')).toBe(completedBefore + 1);
  const afterComplete = await relRow();
  expect(afterComplete.nextActionAt!.getTime()).toBeGreaterThan(Date.now() + 5 * 86_400_000);
  const row = await prisma.followUpEvent.findFirstOrThrow({ where: { relationId: ids.rel, kind: 'NOTE', toNote: text } });
  expect(row.toUserId).toBe(ids.teammate);
  await expect.poll(() => bellsFor(ids.teammate)).toBe(bellsBefore + 1);

  // 3. "Change the current follow-up": prefilled, corrected in place, not counted as completed.
  await gotoSettled(page, `/sales/leads/${ids.rel}`);
  before = await logs();
  await openForm();
  await form.getByTestId('interaction-next-mode-edit').check();
  await expect(form.getByTestId('interaction-next-date')).toHaveValue(afterComplete.nextActionAt!.toISOString().slice(0, 10));
  await form.getByTestId('interaction-next-action-other').check({ force: true });
  await form.getByTestId('interaction-next-note').fill(`Bring the contract draft ${STAMP}`);
  await logOne(`They asked to move the demo ${STAMP}`);
  await expect(page.getByText('Interaction saved and follow-up updated.')).toBeVisible();
  await expect.poll(async () => (await relRow()).nextActionNote).toContain(`Bring the contract draft ${STAMP}`);
  expect(await events('COMPLETED')).toBe(completedBefore + 1);
  expect(await logs()).toBe(before + 1);
});
