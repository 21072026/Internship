import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';

// The admin's record page, /admin/candidates/[id]: a row of links to its
// sections, a to-do field that can be typed into, and on a MARKETING lead none
// of the internship product's fields. Plus the stage editor on a phone.

const PASSWORD = 'RecordPage123!';

test('the record page links to its sections and gives the to-do field room', async ({ page }) => {
  const adminEmail = uniqueEmail('record-admin');
  const mentorEmail = uniqueEmail('record-mentor');
  const menteeEmail = uniqueEmail('record-mentee');
  try {
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Record Admin');
    const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Record Mentor');
    const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Record Mentee');
    await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });

    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await gotoSettled(page, `/admin/candidates/${mentee.id}`);

    const links = page.getByTestId('candidate-sections').getByRole('link');
    await expect(links.first()).toBeVisible();
    const targets = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')!.slice(1)));
    expect(targets).toContain('goals');
    expect(targets).toContain('offers');
    for (const id of targets) await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);

    await links.filter({ hasText: 'Documents' }).click();
    await expect(page.locator('#documents')).toBeInViewport();

    // It shrank to 20px here: the row followed the screen, not the narrow card.
    const box = await page.getByTestId('assign-todo-input').boundingBox();
    expect(box!.width).toBeGreaterThan(180);
  } finally {
    for (const e of [menteeEmail, mentorEmail, adminEmail]) await cleanupByEmail(e);
  }
});

test('a MARKETING lead shows no cohort, project or internship history filters', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const adminEmail = uniqueEmail(`record-madmin-${stamp}`);
  const repEmail = uniqueEmail(`record-mrep-${stamp}`);
  const leadEmail = uniqueEmail(`record-mlead-${stamp}`);
  const org = await prisma.organization.create({
    data: { name: `Record Page ${stamp}`, slug: `record-page-${stamp}`, vertical: 'MARKETING' },
  });
  try {
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Record Sales Admin', org.id);
    const rep = await seedUser(repEmail, PASSWORD, 'MENTOR', 'Record Rep', org.id);
    const lead = await seedUser(leadEmail, PASSWORD, 'MENTEE', 'Record Lead', org.id);
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: rep.id, menteeId: lead.id } });

    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    const refused: string[] = [];
    page.on('response', (r) => { if (r.status() === 403) refused.push(new URL(r.url()).pathname); });
    await gotoSettled(page, `/admin/candidates/${lead.id}`);

    await expect(page.getByTestId('timeline-filter-stage')).toBeVisible();
    for (const kind of ['goal', 'question', 'evaluation', 'report', 'offer']) {
      await expect(page.getByTestId(`timeline-filter-${kind}`)).toHaveCount(0);
    }
    const card = page.locator('#relation-stage');
    await expect(card.getByTestId('stage-select')).toBeVisible();
    await expect(card.getByLabel('Cohort')).toHaveCount(0);
    await expect(card.getByLabel('Project')).toHaveCount(0);
    // The page no longer asks for modules this product does not have.
    expect(refused).toEqual([]);
  } finally {
    for (const e of [leadEmail, repEmail, adminEmail]) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('the stage editor keeps every control inside its row on a phone', async ({ page }) => {
  const adminEmail = uniqueEmail('record-stages');
  await page.setViewportSize({ width: 360, height: 800 });
  try {
    const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Record Stage Admin', org.id);
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await gotoSettled(page, `/admin/organizations/${org.id}/pipeline`);
    const row = page.locator('[data-testid^="stage-row-"]').first();
    await expect(row).toBeVisible();
    const outside = await row.evaluate((el) => {
      const right = el.getBoundingClientRect().right;
      return [...el.querySelectorAll('input, select, button')].filter((c) => c.getBoundingClientRect().right > right).length;
    });
    expect(outside).toBe(0);
    const name = await row.locator('[data-testid^="stage-label-"]').boundingBox();
    expect(name!.width).toBeGreaterThan(150);
  } finally {
    await cleanupByEmail(adminEmail);
  }
});

test('on a phone an admin table shows each row as a labelled block and the filters fold', async ({ page }) => {
  const adminEmail = uniqueEmail('record-phone');
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await page.setViewportSize({ width: 390, height: 844 });
  const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
  const source = await prisma.source.create({ data: { name: `Phone Source ${stamp}`, contactEmail: 'phone@example.com', orgId: org.id } });
  try {
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Record Phone Admin', org.id);
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');

    await gotoSettled(page, '/admin/sources');
    const row = page.getByTestId(`source-row-${source.id}`);
    await expect(row).toBeVisible();
    // Still a table row to a screen reader, and nothing past the screen's edge.
    await expect(row).toHaveRole('row');
    const box = await row.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    const label = await row.locator('td[data-label]').first().evaluate((el) => getComputedStyle(el, '::before').content);
    expect(label).toContain('Contact');

    await gotoSettled(page, '/admin/mentorship?agreement=SIGNED');
    const toggle = page.getByTestId('phone-filters-toggle');
    await expect(page.getByTestId('phone-filters-count')).toHaveText('1');
    await expect(page.getByTestId('mentorship-agreement-filter')).toBeHidden();
    await toggle.click();
    await expect(page.getByTestId('mentorship-agreement-filter')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(toggle).toBeHidden();
    await expect(page.getByTestId('mentorship-agreement-filter')).toBeVisible();

    // The other lists with four or more filters fold them the same way.
    for (const [path, filter] of [
      ['/admin/health', 'health-filter-band'],
      ['/admin/sla', 'sla-filter-stage'],
      ['/admin/weekly-reports', 'weekly-reports-cohort'],
      ['/admin/invitations', 'invitations-status'],
      ['/admin/audit', 'audit-filter-action'],
      ['/admin/support/reports', 'report-filter-type'],
    ]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoSettled(page, path);
      await expect(page.getByTestId('phone-filters-toggle'), path).toBeVisible();
      await expect(page.getByTestId(filter), path).toBeHidden();
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.getByTestId(filter), path).toBeVisible();
    }
  } finally {
    await prisma.source.delete({ where: { id: source.id } });
    await cleanupByEmail(adminEmail);
  }
});
