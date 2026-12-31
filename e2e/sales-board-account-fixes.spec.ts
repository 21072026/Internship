import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * Small fixes from the sales team's feedback (#4048):
 * - the board opens at the top of the page — bringing the first stage with a
 *   card into view used to scroll the page down to the columns;
 * - "New lead" sits beside "What do the icons mean?" instead of on a row of its own;
 * - a person changes their own name in the account settings (the sales shell
 *   has no profile page).
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run.
 */

const PW = 'BoardAccount4048!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const repEmail = uniqueEmail(`ba-rep-${STAMP}`);
let orgId = '';
let repId = '';

test.use({ locale: 'en-GB', viewport: { width: 1280, height: 640 } });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Board ${STAMP}`, slug: `ba-${STAMP}`, vertical: 'MARKETING' } })).id;
  const stages = templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages;
  await prisma.pipelineStage.createMany({ data: stages.map((s) => ({ ...s, orgId })) });
  repId = (await seedUser(repEmail, PW, 'MENTOR', `BA Rep ${STAMP}`, orgId)).id;
  // Cards only in a later stage, so the board scrolls sideways to reach it.
  const later = [...stages].sort((a, b) => a.order - b.order)[Math.min(3, stages.length - 1)].key;
  for (let i = 0; i < 3; i++) {
    const lead = await prisma.user.create({
      data: { orgId, email: `ba-lead-${i}-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: `Contact BA ${i} ${STAMP}`, skills: [] },
    });
    await prisma.mentorshipRelation.create({ data: { orgId, mentorId: repId, menteeId: lead.id, pipelineStatus: later } });
  }
});

test.afterAll(async () => {
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId, role: 'MENTEE' } }).catch(() => {});
  await cleanupByEmail(repEmail);
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the board opens at the top, with "New lead" beside the icon legend', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, '/sales/board');
  await expect(page.getByText(`Contact BA 0 ${STAMP}`, { exact: true }).first()).toBeVisible();
  // Give the first-load scroll a moment to run, then the page is still at its top.
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // One header row: the legend button and "New lead" together.
  const actions = page.getByTestId('board-header-actions');
  await expect(actions.getByTestId('board-legend-toggle')).toBeVisible();
  await expect(actions.getByTestId('sales-board-actions')).toBeVisible();
});

test('a person changes their own name in the account settings', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, '/account');
  const field = page.getByTestId('account-full-name');
  await expect(field).toHaveValue(`BA Rep ${STAMP}`);
  const save = page.getByTestId('account-full-name-save');
  await expect(save).toBeDisabled(); // unchanged
  await field.fill(`  Renamed   Rep ${STAMP} `);
  await save.click();
  await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: repId }, select: { fullName: true } })).fullName).toBe(`Renamed Rep ${STAMP}`);
  // The answer puts the stored spelling into the field; typing before it arrives is overwritten.
  await expect(field).toHaveValue(`Renamed Rep ${STAMP}`);
  // An empty name is refused before anything is sent.
  await field.fill('   ');
  await save.click();
  expect((await prisma.user.findUniqueOrThrow({ where: { id: repId }, select: { fullName: true } })).fullName).toBe(`Renamed Rep ${STAMP}`);
  // The session follows: the panel's account menu shows the new name.
  await gotoSettled(page, '/sales');
  await expect(page.getByTestId('account-menu-button').filter({ visible: true }).first()).toContainText(`Renamed Rep ${STAMP}`);
});
