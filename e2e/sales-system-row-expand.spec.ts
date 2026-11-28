import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * A long line in the lead page's history opens in place (#3995): a follow-up's
 * words sat clipped on one line with only a hover title, which a touch screen
 * never shows. Now the line is a button — a click or a key wraps it whole, the
 * next one folds it again.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run.
 */

const PW = 'SystemRow3995!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const repEmail = uniqueEmail(`sr-rep-${STAMP}`);
const LONG = `Send the signed offer and the onboarding checklist, then confirm the start date with their office manager ${STAMP}`;
let orgId = '';
let relId = '';

test.use({ locale: 'en-GB', viewport: { width: 390, height: 844 } });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Rows ${STAMP}`, slug: `sr-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  const rep = await seedUser(repEmail, PW, 'MENTOR', `SR Rep ${STAMP}`, orgId);
  const lead = await prisma.user.create({
    data: { orgId, email: `sr-lead-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: `Contact SR ${STAMP}`, skills: [] },
  });
  relId = (await prisma.mentorshipRelation.create({ data: { orgId, mentorId: rep.id, menteeId: lead.id, pipelineStatus: 'LEAD_CONTACTED' } })).id;
  await prisma.followUpEvent.create({
    data: { relationId: relId, kind: 'ASSIGNED', toAt: new Date(), toNote: LONG, actorId: rep.id, dedupeKey: `seed-${STAMP}` },
  });
});

test.afterAll(async () => {
  await prisma.followUpEvent.deleteMany({ where: { relation: { orgId } } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId, role: 'MENTEE' } }).catch(() => {});
  await cleanupByEmail(repEmail);
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

const clipped = (el: HTMLElement) => el.scrollWidth > el.clientWidth;

test('a clipped history line opens on a tap and on a key, and folds again', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);

  const line = page.getByTestId('sales-lead-system-headline').filter({ hasText: STAMP });
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  expect(await line.evaluate(clipped)).toBe(true);

  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  expect(await line.evaluate(clipped)).toBe(false);
  await expect(line).toBeInViewport();

  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'false');

  // The keyboard opens it too.
  await line.focus();
  await page.keyboard.press('Enter');
  await expect(line).toHaveAttribute('aria-expanded', 'true');
});
