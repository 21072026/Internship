import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * The lead page's note and interaction entry points (#4049): the note is a card
 * of its own above the estimated value, and "Log interaction" is a button at the
 * top right of the interactions card — the "N" shortcut is in its tooltip and an
 * info icon instead of a line of text.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run.
 */

const PW = 'LeadNoteCard4049!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const repEmail = uniqueEmail(`nc-rep-${STAMP}`);
let orgId = '';
let relId = '';

test.use({ locale: 'en-GB', viewport: { width: 1280, height: 900 } });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Notes ${STAMP}`, slug: `nc-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  const rep = await seedUser(repEmail, PW, 'MENTOR', `NC Rep ${STAMP}`, orgId);
  const lead = await prisma.user.create({
    data: { orgId, email: `nc-lead-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: `Contact NC ${STAMP}`, skills: [] },
  });
  relId = (await prisma.mentorshipRelation.create({ data: { orgId, mentorId: rep.id, menteeId: lead.id, pipelineStatus: 'LEAD_CONTACTED' } })).id;
});

test.afterAll(async () => {
  await prisma.interactionLog.deleteMany({ where: { relation: { orgId } } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId, role: 'MENTEE' } }).catch(() => {});
  await cleanupByEmail(repEmail);
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the note is its own card above the estimated value; "Log interaction" is a header button', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);

  // The note card sits right above the estimated value, in the same column.
  const note = page.getByTestId('sales-lead-note-card');
  const value = page.getByTestId('deal-value-panel');
  await expect(note).toBeVisible();
  await expect(value).toBeVisible();
  const [n, v] = [await note.boundingBox(), await value.boundingBox()];
  expect(n && v && n.y + n.height <= v.y && Math.abs(n.x - v.x) < 2).toBe(true);

  // The header button opens the form; the shortcut text is a tooltip, not a line.
  const card = page.getByTestId('sales-lead-interactions-card');
  await expect(card.getByTestId('interaction-form-open')).toHaveCount(0);
  await expect(card.getByTestId('sales-lead-shortcut-hint')).toHaveAttribute('title', /N/);
  await expect(card.getByTestId('sales-lead-add-interaction')).toHaveAttribute('title', /N/);
  await expect(card).not.toContainText('to log');
  await card.getByTestId('sales-lead-add-interaction').click();
  await expect(page.getByTestId('interaction-form-date')).toBeVisible();
  await page.getByPlaceholder(/notes/i).last().fill(`Header button ${STAMP}`);
  await page.getByRole('button', { name: /log interaction/i }).last().click();
  await expect(page.getByTestId('sales-lead-interaction-row').filter({ hasText: `Header button ${STAMP}` })).toHaveCount(1);

  // The "N" shortcut still opens it.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('n');
  await expect(page.getByTestId('interaction-form-date')).toBeVisible();
});
