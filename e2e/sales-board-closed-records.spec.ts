import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * A closed record stays off the sales board (#4005). Handing on a lead with
 * history closes its record (ENDED_REASSIGNED) and opens a new one for the
 * recipient; the closed one used to stay on the old owner's board — overdue
 * follow-up, "Hand over" button and all — and a lead handed back showed twice.
 * The board lists open records only; the closed period lives on the lead page.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run; the hand-offs go through
 * the real route.
 */

const PW = 'ClosedRecords4005!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const host = asHost(MARKETING_HOST);
const emails: Record<string, string> = {};
const ids: Record<string, string> = {};
let orgId = '';
const contexts: APIRequestContext[] = [];
const leadName = `Contact CR ${STAMP}`;

test.use({ locale: 'en-GB' });

async function as(playwright: { request: { newContext: (o: { baseURL?: string; extraHTTPHeaders?: Record<string, string> }) => Promise<APIRequestContext> } }, baseURL: string | undefined, who: string) {
  const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: host });
  contexts.push(ctx);
  const res = await signInViaApi(ctx, emails[who], PW, { host: MARKETING_HOST, headers: freshIp(`closed-records-${who}`) });
  expect(res.error, `sign-in ${who}`).toBeNull();
  return ctx;
}

async function handOff(ctx: APIRequestContext, relationId: string, toUserId: string) {
  const res = await ctx.post(`/api/sales/leads/${relationId}/handoff`, { headers: host, data: { toUserId, action: 'call', note: 'call them back' } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { relationId: string; mode: 'corrected' | 'transferred' };
}

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Closed ${STAMP}`, slug: `cr-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  for (const key of ['me', 'other']) {
    emails[key] = uniqueEmail(`cr-${key}-${STAMP}`);
    ids[key] = (await seedUser(emails[key], PW, 'MENTOR', `CR ${key} ${STAMP}`, orgId)).id;
  }
  const lead = await prisma.user.create({
    data: { orgId, email: `cr-lead-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: leadName, skills: [] },
  });
  ids.rel = (await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: ids.me, menteeId: lead.id, pipelineStatus: 'LEAD_CONTACTED', nextActionAt: new Date(Date.now() - 2 * 86_400_000), nextActionNote: 'Call back' },
  })).id;
  // History: the hand-off becomes a transfer that closes this record.
  await prisma.interactionLog.create({ data: { relationId: ids.rel, date: new Date(), type: 'Call', subject: `Intro ${STAMP}`, notes: 'Interested.' } });
});

test.afterAll(async () => {
  for (const ctx of contexts) await ctx.dispose();
  await prisma.followUpEvent.deleteMany({ where: { relation: { orgId } } }).catch(() => {});
  await prisma.interactionLog.deleteMany({ where: { relation: { orgId } } }).catch(() => {});
  await prisma.statusChange.deleteMany({ where: { relation: { orgId } } }).catch(() => {});
  await prisma.mentorshipRelation.updateMany({ where: { orgId }, data: { previousRelationId: null } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId, role: 'MENTEE' } }).catch(() => {});
  for (const e of Object.values(emails)) await cleanupByEmail(e);
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('a lead handed on and back is one card on the board; the closed record is not on it', async ({ playwright, baseURL, page }) => {
  test.slow();
  const me = await as(playwright, baseURL, 'me');
  const other = await as(playwright, baseURL, 'other');

  // Handed on: the old record closes, the colleague gets a new one.
  const out = await handOff(me, ids.rel, ids.other);
  expect(out.mode).toBe('transferred');
  expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: ids.rel }, select: { status: true } })).status).toBe('COMPLETED');

  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, emails.me, PW, '/sales');
  // Settled on the board's own read, which is what this test is about.
  const boardRead = () => page.waitForResponse((r) => r.url().includes('/api/mentorship?surface=sales') && r.ok(), { timeout: 30_000 });
  let read = boardRead();
  await gotoSettled(page, '/sales/board');
  expect(new URL((await read).url()).searchParams.get('status')).toBe('ACTIVE');
  const cards = page.getByTestId('board-card').filter({ hasText: leadName });
  await expect(cards).toHaveCount(0);

  // Handed back: one card, the open record — not the closed one beside it.
  await handOff(other, out.relationId, ids.me);
  read = boardRead();
  await page.reload();
  await read;
  await expect(cards).toHaveCount(1, { timeout: 20_000 });
  await expect(cards.locator(`a[href="/sales/leads/${out.relationId}"]`)).toHaveCount(1);
  await expect(cards.locator(`a[href="/sales/leads/${ids.rel}"]`)).toHaveCount(0);
});
