import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #813: org-branded internship certificate / reference letter PDF, generated
// by the mentor/admin from a completed relation, stored as the mentee's
// CERTIFICATE Document, and downloadable only by the mentee, their mentor, or
// an admin.
test('certificate: mentor generates a PDF for a completed internship; mentee downloads it, another mentee is forbidden', async ({ browser }) => {
  const mentorEmail = uniqueEmail('cert-mentor');
  const menteeEmail = uniqueEmail('cert-mentee');
  const otherEmail = uniqueEmail('cert-other');
  const pw = 'CertPass123';
  const mentor = await seedUser(mentorEmail, pw, 'MENTOR', 'Cert Mentor');
  const mentee = await seedUser(menteeEmail, pw, 'MENTEE', 'Cert Mentee');
  const other = await seedUser(otherEmail, pw, 'MENTEE', 'Cert Other');
  await prisma.user.update({ where: { id: mentee.id }, data: { skills: ['React', 'SQL'] } });

  // The completed internship this test issues a certificate for.
  const relation = await prisma.mentorshipRelation.create({
    data: {
      mentorId: mentor.id,
      menteeId: mentee.id,
      status: 'COMPLETED',
      pipelineStatus: 'INTERNSHIP_COMPLETED_490',
      completedAt: new Date(),
    },
  });
  // A still-active relation: the certificate action must stay unavailable.
  const activeRel = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: other.id, status: 'ACTIVE', pipelineStatus: 'APPLICATION_100' },
  });

  const mentorCtx = await browser.newContext();
  const menteeCtx = await browser.newContext();
  const otherCtx = await browser.newContext();
  let docId = '';
  try {
    const mentorPage = await mentorCtx.newPage();
    await signInAndSettle(mentorPage, mentorEmail, pw, '/mentor');

    // Not eligible yet (still ACTIVE, first pipeline stage): the API rejects it
    // even if someone drives it directly, not just the hidden button.
    const blocked = await mentorPage.request.post(`/api/mentorship/${activeRel.id}/certificate`, {
      data: { variant: 'CERTIFICATE', locale: 'en', body: 'Draft.' },
    });
    expect(blocked.status()).toBe(400);

    // UI: the mentee detail page shows the action for the completed relation
    // and generates through the actual form, not just the API.
    await mentorPage.goto(`/mentor/mentees/${relation.id}`);
    const genButton = mentorPage.getByTestId('generate-certificate-button');
    await expect(genButton).toBeVisible({ timeout: 10_000 });
    await genButton.click();
    await expect(mentorPage.getByTestId('certificate-modal')).toBeVisible();
    // The reference draft carries a note to its author, which must not be signed.
    await mentorPage.getByTestId('variant-reference').click();
    await mentorPage.getByTestId('generate-certificate-submit').click();
    await expect(mentorPage.getByTestId('certificate-modal').getByRole('alert')).toContainText('square brackets');
    // A written letter outlives a changed date, the other variant, a click beside the window and Escape.
    const body = mentorPage.getByTestId('certificate-body');
    await expect(body).toHaveValue(/React, SQL/);
    await body.fill('My own letter.');
    await mentorPage.getByTestId('certificate-modal').locator('input[type="date"]').first().fill('2026-01-05');
    await expect(body).toHaveValue('My own letter.');
    await mentorPage.getByTestId('variant-certificate').click();
    await expect(body).toHaveValue(/5 January 2026/);
    await mentorPage.mouse.click(5, 5);
    await expect(mentorPage.getByTestId('certificate-modal')).toBeVisible();
    await mentorPage.keyboard.press('Escape');
    await expect(mentorPage.getByTestId('certificate-modal')).toBeHidden();
    await genButton.click();
    await mentorPage.getByTestId('variant-reference').click();
    await expect(body).toHaveValue('My own letter.');
    await mentorPage.getByTestId('certificate-back-to-draft').click();
    await expect(body).toHaveValue(/5 January 2026/);
    await mentorPage.getByTestId('variant-certificate').click();
    // The last day counts, and an end before the start never reaches the PDF.
    const dates = mentorPage.getByTestId('certificate-modal').locator('input[type="date"]');
    await dates.nth(0).fill('2026-03-01');
    await dates.nth(1).fill('2026-05-31');
    await expect(body).toHaveValue(/Duration: \*\*3 months\*\*/);
    await dates.nth(1).fill('2026-02-01');
    await mentorPage.getByTestId('generate-certificate-submit').click();
    await expect(mentorPage.getByTestId('certificate-modal').getByRole('alert')).toContainText('Check the dates');
    await mentorPage.getByTestId('certificate-body').fill('Certificate body edited by the mentor for this e2e test.');
    await mentorPage.getByTestId('generate-certificate-submit').click();
    await expect(mentorPage.getByTestId('certificate-generated')).toBeVisible({ timeout: 15_000 });

    const list = await mentorPage.request.get(`/api/documents?userId=${mentee.id}`);
    const docs = (await list.json()).documents as { id: string; type: string }[];
    const cert = docs.find((d) => d.type === 'CERTIFICATE');
    expect(cert).toBeTruthy();
    docId = cert!.id;

    const dl = await mentorPage.request.get(`/api/documents/${docId}`);
    expect(dl.ok()).toBeTruthy();
    expect(dl.headers()['content-type']).toContain('application/pdf');

    // The mentee downloads their own certificate from the portal.
    const menteePage = await menteeCtx.newPage();
    await signInAndSettle(menteePage, menteeEmail, pw, '/portal');
    const selfDl = await menteePage.request.get(`/api/documents/${docId}`);
    expect(selfDl.ok()).toBeTruthy();
    // The documents list moved off the dashboard to /portal/profile (#916).
    await menteePage.goto('/portal/profile');
    await expect(menteePage.getByTestId(`doc-${docId}`)).toBeVisible({ timeout: 10_000 });

    // An unrelated mentee is forbidden.
    const otherPage = await otherCtx.newPage();
    await signInAndSettle(otherPage, otherEmail, pw, '/portal');
    const otherDl = await otherPage.request.get(`/api/documents/${docId}`);
    expect(otherDl.status()).toBe(403);

    // Admin has the same action on their own candidate-detail page (#813:
    // scope is admin + mentor, and the admin's real navigation path is
    // /admin/candidates/[id], not the mentor shell's /mentor/mentees/[id]).
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await signInAndSettle(adminPage, ADMIN_EMAIL, ADMIN_PASSWORD, '/admin');
    await adminPage.goto(`/admin/candidates/${mentee.id}`);
    await expect(adminPage.getByTestId('generate-certificate-button')).toBeVisible({ timeout: 10_000 });
    await adminCtx.close();
  } finally {
    await mentorCtx.close();
    await menteeCtx.close();
    await otherCtx.close();
    if (docId) await prisma.document.deleteMany({ where: { id: docId } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: { in: [relation.id, activeRel.id] } } });
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(otherEmail);
  }
});

test('certificate: an admin issues them for the completed pairs that have none, once each', async ({ page }) => {
  const stamp = Date.now();
  const emails = [1, 2, 3].map((n) => uniqueEmail(`certbulk-${n}`));
  const mentorEmail = uniqueEmail('certbulk-mentor');
  const mentor = await seedUser(mentorEmail, 'CertPass123', 'MENTOR', 'Bulk Cert Mentor');
  const org = (await prisma.user.findUniqueOrThrow({ where: { id: mentor.id }, select: { orgId: true } })).orgId;
  const cohort = await prisma.cohort.create({ data: { name: `Cert programme ${stamp}`, orgId: org } });
  const [finished, undated, early] = await Promise.all(emails.map((e, n) => seedUser(e, 'CertPass123', 'MENTEE', `Bulk Cert ${n + 1}`)));
  const pair = (menteeId: string, data: object) =>
    prisma.mentorshipRelation.create({
      data: { mentorId: mentor.id, menteeId, cohortId: cohort.id, orgId: org, status: 'COMPLETED', lifecycleState: 'COMPLETED', startDate: new Date('2026-03-01'), completedAt: new Date('2026-05-31'), ...data },
    });
  const a = await pair(finished.id, {});
  const b = await pair(undated.id, { completedAt: null });
  const c = await pair(early.id, { lifecycleState: 'ENDED_EARLY' });
  try {
    await signInAndSettle(page, ADMIN_EMAIL, ADMIN_PASSWORD, '/admin');
    await page.goto(`/admin/mentorship?attention=certificate-missing&program=${cohort.id}`);
    await expect(page.getByTestId(`mentorship-row-${a.id}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`mentorship-row-${b.id}`)).toBeVisible();
    // One that ended early was not completed.
    await expect(page.getByTestId(`mentorship-row-${c.id}`)).toHaveCount(0);
    await page.getByTestId('certificates-select-all').check();
    await page.getByTestId('certificates-locale').selectOption('de');
    await page.getByTestId('certificates-signature').fill('Programme Lead');
    await page.getByTestId('certificates-apply').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('toast-stack').filter({ hasText: 'Certificates issued: 1' })).toContainText('Without a usable start and end date: 1', { timeout: 30_000 });
    await expect(page.getByTestId(`mentorship-row-${a.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`mentorship-row-${b.id}`)).toBeVisible();
    const docs = await prisma.document.findMany({ where: { ownerId: { in: [finished.id, undated.id, early.id] } }, select: { ownerId: true, title: true } });
    expect(docs).toEqual([{ ownerId: finished.id, title: 'Praktikumsbescheinigung — Bulk Cert 1' }]);
    expect(await prisma.notification.count({ where: { userId: finished.id, type: 'certificate.issued' } })).toBe(1);

    // Asked again for the same pairs, nobody gets a second one.
    const again = await page.request.post('/api/admin/mentorship/certificates', { data: { ids: [a.id, c.id, 'nobody'], locale: 'en' } });
    expect(await again.json()).toEqual({ issued: 0, already: 1, noDates: 0, skipped: 2 });

    // The programme's certificates in one file, to print.
    await page.goto('/admin/cohorts');
    await page.getByTestId(`cohort-actions-${cohort.id}`).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`cohort-certificates-${cohort.id}`).click()]);
    expect(file.suggestedFilename()).toBe(`Certificates Cert programme ${stamp}.pdf`);
    await prisma.document.deleteMany({ where: { ownerId: finished.id } });
    const none = await page.request.get(`/api/cohorts/${cohort.id}/certificates`);
    expect([none.status(), (await none.json()).code]).toEqual([404, 'no_certificates']);
  } finally {
    for (const e of [...emails, mentorEmail]) await cleanupByEmail(e);
    await prisma.cohort.delete({ where: { id: cohort.id } });
  }
});
