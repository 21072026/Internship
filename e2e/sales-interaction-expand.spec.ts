import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
// Static import: Playwright resolves the `@/…` alias in the spec's import graph only.
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

/**
 * An interaction opens from its first line and its text can be copied (#4034),
 * and the wordmark leads back to the panel's home (#4035).
 *
 * The lead page's interactions showed the first line clipped, with the whole
 * text only in a hover title — and an interaction without a subject carries its
 * whole note on that line, so on a phone it could not be read at all. Open, the
 * text is plain, selectable text (a button's text is not), and only the chevron
 * folds it again.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org per run.
 */

const PW = 'InteractionExpand4034!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const repEmail = uniqueEmail(`ix-rep-${STAMP}`);
const NOTE_ONLY = `Called the office: they want the offer in writing first and a second call next week to compare plans ${STAMP}`;
const SUBJECT = `Demo follow-up ${STAMP}`;
const DETAIL = `Asked for the price list, the onboarding timeline and a reference customer in the same industry ${STAMP}`;
let orgId = '';
let relId = '';

test.use({ locale: 'en-GB', viewport: { width: 390, height: 844 } });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Interactions ${STAMP}`, slug: `ix-${STAMP}`, vertical: 'MARKETING' } })).id;
  await prisma.pipelineStage.createMany({ data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId })) });
  const rep = await seedUser(repEmail, PW, 'MENTOR', `IX Rep ${STAMP}`, orgId);
  const lead = await prisma.user.create({
    data: { orgId, email: `ix-lead-${STAMP}@import.local`, password: 'x', role: 'MENTEE', fullName: `Contact IX ${STAMP}`, skills: [] },
  });
  relId = (await prisma.mentorshipRelation.create({ data: { orgId, mentorId: rep.id, menteeId: lead.id, pipelineStatus: 'LEAD_CONTACTED' } })).id;
  await prisma.interactionLog.createMany({
    data: [
      { relationId: relId, date: new Date(Date.now() - 60_000), type: 'Meeting', notes: NOTE_ONLY, authorId: rep.id },
      { relationId: relId, date: new Date(), type: 'Meeting', subject: SUBJECT, notes: DETAIL, authorId: rep.id },
    ],
  });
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

const clipped = (el: HTMLElement) => el.scrollWidth > el.clientWidth;

test('an interaction opens from its first line, reads whole, can be selected, and folds from the chevron', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);

  // A note without a subject: the whole note is the first line.
  const noteOnly = page.getByTestId('sales-lead-interaction-row').filter({ hasText: NOTE_ONLY });
  const headline = noteOnly.getByTestId('sales-lead-interaction-headline');
  expect(await headline.evaluate(clipped)).toBe(true);
  await headline.click();
  await expect(noteOnly).toHaveAttribute('data-open', 'true');
  await expect(noteOnly.getByTestId('sales-lead-interaction-toggle')).toHaveAttribute('aria-expanded', 'true');
  // Open, it is plain text — no button — and wraps whole.
  const open = noteOnly.getByTestId('sales-lead-interaction-headline');
  expect(await open.evaluate((el) => el.tagName)).toBe('SPAN');
  expect(await open.evaluate(clipped)).toBe(false);
  // Selecting part of it keeps it open (a click on the text does nothing).
  await open.click();
  await expect(noteOnly).toHaveAttribute('data-open', 'true');
  const selected = await open.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    return sel.toString();
  });
  expect(selected).toContain(STAMP);
  // The chevron folds it.
  await noteOnly.getByTestId('sales-lead-interaction-toggle').click();
  await expect(noteOnly).not.toHaveAttribute('data-open', 'true');

  // With a subject: the first line opens the note under it too.
  const withSubject = page.getByTestId('sales-lead-interaction-row').filter({ hasText: SUBJECT });
  await withSubject.getByTestId('sales-lead-interaction-headline').click();
  const note = withSubject.getByTestId('sales-lead-interaction-note');
  expect(await note.evaluate((el) => el.tagName)).toBe('P');
  expect(await note.evaluate(clipped)).toBe(false);
  await expect(note).toContainText(DETAIL);
  // And from the keyboard: the chevron is a button.
  await withSubject.getByTestId('sales-lead-interaction-toggle').focus();
  await page.keyboard.press('Enter');
  await expect(withSubject).not.toHaveAttribute('data-open', 'true');
});

test('a logged interaction can be corrected and deleted from the lead page (#4273)', async ({ page }) => {
  const day = new Date(Date.UTC(2026, 0, 14));
  const wrong = await prisma.interactionLog.create({
    data: { relationId: relId, date: day, type: 'Call', subject: `Wrong ${STAMP}`, notes: 'Typo note', callDirection: 'IN', callMinutes: 5 },
  });
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);
  const row = page.getByTestId('sales-lead-interaction-row').filter({ hasText: STAMP }).filter({ hasText: 'Typo note' });
  await expect(row.getByTestId('sales-lead-interaction-edit')).toHaveCount(0);
  await row.getByTestId('sales-lead-interaction-headline').click();
  await row.getByTestId('sales-lead-interaction-edit').click();
  // A log that never had a time offers a day, not an invented hour.
  await expect(page.getByTestId('interaction-edit-date')).toHaveValue('2026-01-14');
  await page.getByTestId('interaction-edit-notes').fill('Corrected note');
  await page.getByTestId('interaction-edit-minutes').fill('12');
  await page.getByTestId('interaction-edit-save').click();
  await expect(page.getByTestId('interaction-edit')).toHaveCount(0);
  await expect(page.getByText('Corrected note')).toBeVisible();
  const stored = await prisma.interactionLog.findUniqueOrThrow({ where: { id: wrong.id } });
  expect(stored).toMatchObject({ notes: 'Corrected note', callMinutes: 12, callDirection: 'IN', type: 'Call', subject: `Wrong ${STAMP}` });
  expect(stored.date.getTime()).toBe(day.getTime());

  // A meeting has no direction or length: the server drops them with the type.
  await page.getByTestId('sales-lead-interaction-edit').click();
  await page.getByTestId('interaction-edit-type').selectOption('Meeting');
  await page.getByTestId('interaction-edit-save').click();
  await expect(page.getByTestId('interaction-edit')).toHaveCount(0);
  expect(await prisma.interactionLog.findUnique({ where: { id: wrong.id } })).toMatchObject({ type: 'Meeting', callMinutes: null, callDirection: null });

  await page.getByTestId('sales-lead-interaction-edit').click();
  await page.getByTestId('interaction-edit-delete').click();
  await page.getByTestId('confirm-dialog-cancel').click();
  expect(await prisma.interactionLog.count({ where: { id: wrong.id } })).toBe(1);
  await page.getByTestId('interaction-edit-delete').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(page.getByText('Corrected note')).toHaveCount(0);
  expect(await prisma.interactionLog.count({ where: { id: wrong.id } })).toBe(0);
});

test('the wordmark leads back to the panel home (#4035)', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PW, '/sales');
  await gotoSettled(page, `/sales/leads/${relId}`);
  // On a phone the top bar carries it; the sidebar copy sits in the closed drawer.
  const link = page.getByTestId('brand-home-link').filter({ visible: true }).first();
  await expect(link).toHaveAttribute('href', '/sales');
  await link.click();
  await page.waitForURL((u) => u.pathname === '/sales', { timeout: 20_000 });
});
