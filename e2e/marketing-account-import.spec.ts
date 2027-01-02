import { test, expect } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, signInAsFreshUser, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';
import { acceptConfirmDialog } from './helpers/confirm';

// The marketing account import, run from the admin panel (#2552, with the
// #2554 columns). The CLI cannot run in the production container, so this
// panel is how the real customer table gets in — and what this spec pins is the
// promise the cutover checklist (docs/marketing-import.md) rests on:
//
//   1. the shipped sample file previews with the right report and writes
//      NOTHING; apply writes exactly what the preview said; a second apply of
//      the same file is all UNCHANGED;
//   2. the #2554 dates and external ids land where the reminders, the usage
//      feed and the cohort reports read them;
//   3. an INTERNSHIP org never sees the mode and the route answers it
//      403 `vertical_mismatch`; a MENTOR (a MARKETING rep) gets 403.

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'MktImport123';
const FIXTURE = path.join(__dirname, '..', 'scripts', 'fixtures', 'marketing-accounts-sample.csv');
const ROUTE = '/api/admin/import/marketing-accounts';

async function marketingOrg(stamp: string) {
  const org = await prisma.organization.create({
    data: { name: `Import MKT ${stamp}`, slug: `import-mkt-${stamp}`, vertical: 'MARKETING' },
  });
  const preset = defaultTemplateForVertical('MARKETING');
  if (!preset) throw new Error('MARKETING must provision a stage preset');
  const stages = templateStagePayload(preset, 'en').stages;
  await prisma.pipelineStage.createMany({
    data: stages.map((st) => ({
      orgId: org.id,
      key: st.key,
      label: st.label,
      order: st.order,
      isTerminal: st.isTerminal,
      isOffPath: st.isOffPath,
      color: st.color,
    })),
  });
  return org;
}

async function cleanupOrg(orgId: string, emails: string[]) {
  const companies = await prisma.company.findMany({ where: { orgId }, select: { id: true } });
  const companyIds = companies.map((c) => c.id);
  const relations = await prisma.mentorshipRelation.findMany({ where: { orgId }, select: { id: true } });
  await prisma.statusChange.deleteMany({ where: { relationId: { in: relations.map((r) => r.id) } } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId, companyId: { in: companyIds } } }).catch(() => {});
  for (const email of emails) await cleanupByEmail(email);
  await prisma.company.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.activityLog.deleteMany({ where: { targetId: orgId } }).catch(() => {});
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.setting.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.tag.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
}

async function counts(page: import('@playwright/test').Page) {
  const report = page.getByTestId('marketing-import-report');
  const out: Record<string, number> = {};
  for (const s of ['CREATE', 'UPDATE', 'UNCHANGED', 'SKIP', 'ERROR']) {
    out[s] = Number(await report.getByTestId(`marketing-import-count-${s}`).getAttribute('data-count'));
  }
  return out;
}

test('the sample file: preview writes nothing, apply lands it, a second apply is all UNCHANGED', async ({ page }) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await marketingOrg(stamp);
  const adminEmail = uniqueEmail('mkt-import-admin');
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Import Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });

  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');

    // A MARKETING org opens the panel on its own product's import.
    await expect(page.getByTestId('import-mode-marketing')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('marketing-import-file').setInputFiles(FIXTURE);
    await expect(page.getByTestId('marketing-import-text')).toHaveValue(readFileSync(FIXTURE, 'utf8'));
    await expect(page.getByTestId('marketing-import-apply')).toBeDisabled();

    // 1. Preview.
    await page.getByTestId('marketing-import-preview').click();
    const report = page.getByTestId('marketing-import-report');
    await expect(report).toHaveAttribute('data-dry-run', 'true', { timeout: 30_000 });
    expect(await counts(page)).toEqual({ CREATE: 6, UPDATE: 0, UNCHANGED: 0, SKIP: 0, ERROR: 0 });
    // The two soft cases are in the attention list: a stage without a contact
    // (row 3) and a trial without an end date (row 6, #2554's default window).
    await expect(report.getByTestId('marketing-import-row-3')).toContainText('neither an e-mail address nor a phone number');
    await expect(report.getByTestId('marketing-import-row-6')).toContainText('the trial runs 30 days from the day of the import');
    // The PII-free cutover numbers (#2555).
    await expect(report.getByTestId('marketing-import-metrics')).toHaveText(
      '6 companies (0 matched) · external id on 5 · 2 trials: end from file 1, kept 0, default window 1, missing 0',
    );
    expect(await prisma.company.count({ where: { orgId: org.id } })).toBe(0);
    expect(await prisma.mentorshipRelation.count({ where: { orgId: org.id } })).toBe(0);

    // 2. Apply — the same request with writing on, after one confirmation.
    await expect(page.getByTestId('marketing-import-apply')).toBeEnabled();
    await page.getByTestId('marketing-import-apply').click();
    await acceptConfirmDialog(page);
    await expect(report).toHaveAttribute('data-dry-run', 'false', { timeout: 60_000 });
    expect(await counts(page)).toEqual({ CREATE: 6, UPDATE: 0, UNCHANGED: 0, SKIP: 0, ERROR: 0 });
    // An apply spends the preview: the next apply needs a fresh one.
    await expect(page.getByTestId('marketing-import-apply')).toBeDisabled();

    const companies = await prisma.company.findMany({ where: { orgId: org.id }, select: { name: true, externalId: true } });
    expect(companies).toHaveLength(6);
    expect(companies.filter((c) => c.externalId).length).toBe(5);
    const relations = await prisma.mentorshipRelation.findMany({
      where: { orgId: org.id },
      select: { pipelineStatus: true, mentorId: true, trialStartedAt: true, trialEndsAt: true, startDate: true, company: { select: { name: true } } },
    });
    // Rows 1, 2, 4, 5 and 6 carry a contact; row 3 does not and places no record.
    expect(relations).toHaveLength(5);
    for (const r of relations) expect(r.mentorId).toBe(admin.id);
    const byName = Object.fromEntries(relations.map((r) => [r.company?.name, r]));
    const kaya = byName['Kaya Elektronik Ltd. Şti.'];
    expect(kaya.pipelineStatus).toBe('TRIAL_ACTIVE');
    expect(kaya.trialStartedAt?.toISOString()).toBe('2026-09-15T00:00:00.000Z');
    expect(kaya.trialEndsAt?.toISOString()).toBe('2026-10-15T00:00:00.000Z');
    expect(kaya.startDate.toISOString()).toBe('2026-09-15T00:00:00.000Z');
    const weber = byName['Weber Werkzeuge KG'];
    expect(weber.trialEndsAt).not.toBeNull();
    expect(weber.trialEndsAt!.getTime() - weber.trialStartedAt!.getTime()).toBe(30 * 24 * 60 * 60 * 1000);
    expect(byName['Grüße Süßwaren GmbH'].startDate.toISOString()).toBe('2025-02-10T00:00:00.000Z');

    // Counts only in the activity log — no name, no address.
    const logged = await prisma.activityLog.findMany({ where: { action: 'marketing.accounts.imported', targetId: org.id } });
    expect(logged).toHaveLength(1);
    expect(logged[0].actorId).toBe(admin.id);
    expect(logged[0].detail).toMatch(/^rows=6 CREATE=6 UPDATE=0 UNCHANGED=0 SKIP=0 ERROR=0$/);

    // 3. The re-check the guide asks for: preview again, then apply again —
    // every row UNCHANGED, and nothing new in the database.
    await page.getByTestId('marketing-import-preview').click();
    await expect(report).toHaveAttribute('data-dry-run', 'true', { timeout: 30_000 });
    await expect(report.getByTestId('marketing-import-count-UNCHANGED')).toHaveAttribute('data-count', '6');
    await page.getByTestId('marketing-import-apply').click();
    await acceptConfirmDialog(page);
    await expect(report).toHaveAttribute('data-dry-run', 'false', { timeout: 60_000 });
    expect(await counts(page)).toEqual({ CREATE: 0, UPDATE: 0, UNCHANGED: 6, SKIP: 0, ERROR: 0 });
    await expect(report.getByTestId('marketing-import-metrics')).toHaveText(
      '6 companies (6 matched) · external id on 5 · 2 trials: end from file 0, kept 2, default window 0, missing 0',
    );
    expect(await prisma.company.count({ where: { orgId: org.id } })).toBe(6);
    expect(await prisma.mentorshipRelation.count({ where: { orgId: org.id } })).toBe(5);
    expect(await prisma.statusChange.count({ where: { relation: { orgId: org.id } } })).toBe(0);
  } finally {
    await cleanupOrg(org.id, [adminEmail]);
  }
});

test('a hand-kept list: its own status words become stages, its notes land on the company', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await marketingOrg(stamp);
  const adminEmail = uniqueEmail('mkt-import-words');
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Words Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
  const list = [
    'Firma;E-Mail;Nächster Kontakt;Status;Notiz',
    'Alpha Handel GmbH;a@alpha.example;15.01.2027;Angebot;Messe Köln',
    'Beta Handel GmbH;b@beta.example;;angebot;',
    'Gamma Handel GmbH;;;Papierkorb;',
  ].join('\n');

  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    await page.getByTestId('marketing-import-text').fill(list);
    await expect(page.getByTestId('column-mapping-unused')).toHaveCount(0);
    await page.getByTestId('marketing-import-preview').click();

    // Every row is refused: nothing to apply, and the two unknown words are asked for once each.
    const words = page.getByTestId('marketing-import-stage-words');
    await expect(words.getByRole('combobox')).toHaveCount(2, { timeout: 30_000 });
    expect((await counts(page)).ERROR).toBe(3);
    await expect(page.getByTestId('marketing-import-apply')).toBeDisabled();
    await expect(page.getByTestId('marketing-import-apply-note')).toContainText('nothing to write');

    await words.getByLabel('Angebot').selectOption('to:LEAD_QUALIFIED');
    await words.getByLabel('Papierkorb').selectOption('to:');
    await expect(page.getByTestId('marketing-import-apply')).toBeDisabled();
    await page.getByTestId('marketing-import-stage-words-preview').click();
    await expect(page.getByTestId('marketing-import-apply')).toBeEnabled({ timeout: 30_000 });
    expect(await counts(page)).toEqual({ CREATE: 3, UPDATE: 0, UNCHANGED: 0, SKIP: 0, ERROR: 0 });
    await expect(words.getByRole('combobox')).toHaveCount(2);
    // No external ids and no trials in this list: no line of zeros about them.
    await expect(page.getByTestId('marketing-import-metrics')).toHaveCount(0);

    await page.getByTestId('marketing-import-apply').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('marketing-import-report')).toHaveAttribute('data-dry-run', 'false', { timeout: 60_000 });
    const relations = await prisma.mentorshipRelation.findMany({
      where: { orgId: org.id },
      select: { pipelineStatus: true, nextActionAt: true, company: { select: { name: true } } },
      orderBy: { company: { name: 'asc' } },
    });
    expect(relations.map((r) => [r.company?.name, r.pipelineStatus, r.nextActionAt?.toISOString() ?? null])).toEqual([
      ['Alpha Handel GmbH', 'LEAD_QUALIFIED', '2027-01-15T00:00:00.000Z'],
      ['Beta Handel GmbH', 'LEAD_QUALIFIED', null],
    ]);
    const notes = () => prisma.accountNote.findMany({ where: { orgId: org.id }, select: { body: true, kind: true, authorId: true, company: { select: { name: true } } } });
    expect(await notes()).toEqual([{ body: 'Messe Köln', kind: 'NOTE', authorId: admin.id, company: { name: 'Alpha Handel GmbH' } }]);

    // The same list again adds nothing, the note included.
    await page.getByTestId('marketing-import-preview').click();
    await expect(page.getByTestId('marketing-import-count-UNCHANGED')).toHaveAttribute('data-count', '3', { timeout: 30_000 });

    // Everywhere a lead is listed, the customer's own address: never the stand-in we generated.
    const alpha = await prisma.user.findFirstOrThrow({ where: { orgId: org.id, role: 'MENTEE', company: { name: 'Alpha Handel GmbH' } } });
    expect(alpha.email).toContain('@import.local');
    const answers = await page.evaluate(async (id) => ({
      card: await (await fetch(`/api/people/${id}/card`)).text(),
      directory: await (await fetch('/api/users?view=directory')).text(),
      duplicates: await (await fetch('/api/admin/duplicates?q=a%40alpha.example')).text(),
    }), alpha.id);
    for (const body of Object.values(answers)) {
      expect(body).toContain('a@alpha.example');
      expect(body).not.toContain('import.local');
    }
    await gotoSettled(page, '/admin');
    await expect(page.getByRole('paragraph').filter({ hasText: 'a@alpha.example' }).first()).toBeVisible();
    await expect(page.getByText('import.local')).toHaveCount(0);
  } finally {
    await cleanupOrg(org.id, [adminEmail]);
  }
});

test('a contact export of another CRM: names in two columns, the owner by name, several people of one company', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await marketingOrg(stamp);
  const adminEmail = uniqueEmail('mkt-people-admin');
  const repEmail = uniqueEmail('mkt-people-rep');
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'People Admin');
  const rep = await seedUser(repEmail, PW, 'MENTOR', 'Sam Ümit Rep');
  await prisma.user.updateMany({ where: { id: { in: [admin.id, rep.id] } }, data: { orgId: org.id } });
  const file = [
    'First Name,Last Name,Company Name,Email,Job Title,Contact owner',
    `Ada,Weber,Acme ${stamp},ada-${stamp}@acme.example,Purchasing,Sam Ümit Rep`,
    `Ben,Koch,Acme ${stamp},ben-${stamp}@acme.example,CEO,Sam Ümit Rep`,
  ].join('\n');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    await page.getByTestId('marketing-import-text').fill(file);
    await page.getByTestId('marketing-import-preview').click();
    const report = page.getByTestId('marketing-import-report');
    await expect(report).toHaveAttribute('data-dry-run', 'true', { timeout: 30_000 });
    expect(await counts(page)).toEqual({ CREATE: 1, UPDATE: 1, UNCHANGED: 0, SKIP: 0, ERROR: 0 });
    await expect(report.getByTestId('marketing-import-row-2')).toContainText('another contact of the company in row 1');

    // No stage in the list: chosen once here, or the companies come without a lead.
    await page.getByTestId('marketing-import-default-stage').selectOption('LEAD_NEW');
    await expect(page.getByTestId('marketing-import-apply')).toBeDisabled();
    await page.getByTestId('marketing-import-default-stage-preview').click();
    await expect(page.getByTestId('marketing-import-apply')).toBeEnabled({ timeout: 30_000 });

    await page.getByTestId('marketing-import-apply').click();
    await acceptConfirmDialog(page);
    await expect(report).toHaveAttribute('data-dry-run', 'false', { timeout: 30_000 });
    await expect(page.getByTestId('marketing-import-next').getByRole('link')).toHaveCount(2);
    // The one lead it added takes a tag, to be found again as this list.
    await page.getByTestId('import-tag-name').fill('Trade fair');
    await page.getByTestId('import-tag-add').click();
    await expect(page.getByTestId('import-tag')).toContainText('Tagged “Trade fair”: 1');
    expect(await prisma.userTag.count({ where: { tag: { orgId: org.id, name: 'Trade fair' } } })).toBe(1);
    const company = await prisma.company.findFirstOrThrow({
      where: { orgId: org.id },
      select: { contactName: true, contactPosition: true, contacts: { select: { name: true, position: true, orgId: true } } },
    });
    expect(company).toEqual({
      contactName: 'Ada Weber', contactPosition: 'Purchasing', contacts: [{ name: 'Ben Koch', position: 'CEO', orgId: org.id }],
    });
    expect((await prisma.mentorshipRelation.findMany({ where: { orgId: org.id }, select: { mentorId: true } }))).toEqual([{ mentorId: rep.id }]);
  } finally {
    await cleanupOrg(org.id, [adminEmail, repEmail]);
  }
});

test('an import is taken back: new companies go with their leads, one that was worked with stays', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await marketingOrg(stamp);
  const adminEmail = uniqueEmail('mkt-undo-admin');
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Undo Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
  const older = await prisma.company.create({ data: { name: `Old Shop ${stamp}`, country: 'DE', orgId: org.id, createdAt: new Date(Date.now() - 3 * 86_400_000) } });

  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    await page.getByTestId('marketing-import-text').fill(
      [
        'name,country,stage,contact_email,mrr,note',
        `One ${stamp},DE,LEAD_QUALIFIED,one-${stamp}@example.com,120,Met at the fair`,
        `Two ${stamp},DE,LEAD_QUALIFIED,two-${stamp}@example.com,,`,
        `Three ${stamp},DE,,,,`,
        `Old Shop ${stamp},DE,,,,`,
      ].join('\n'),
    );
    await page.getByTestId('marketing-import-preview').click();
    await expect(page.getByTestId('marketing-import-apply')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('marketing-import-apply').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('import-undo')).toBeVisible({ timeout: 30_000 });
    expect(await prisma.company.count({ where: { orgId: org.id } })).toBe(4);
    // Somebody took a note on this one in the meantime.
    const two = await prisma.company.findFirstOrThrow({ where: { orgId: org.id, name: `Two ${stamp}` }, select: { id: true } });
    await prisma.accountNote.create({ data: { orgId: org.id, companyId: two.id, body: 'Called', happenedAt: new Date(), createdAt: new Date(Date.now() + 60_000) } });

    await page.getByTestId('import-undo').click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('marketing-import-undone')).toHaveText('Import undone. Companies removed: 2. Kept because they were already being worked with: 1.');
    const left = await prisma.company.findMany({ where: { orgId: org.id }, select: { id: true } });
    expect(left.map((c) => c.id).sort()).toEqual([older.id, two.id].sort());
    expect(await prisma.user.count({ where: { orgId: org.id, role: 'MENTEE' } })).toBe(1);
    expect(await prisma.mentorshipRelation.count({ where: { orgId: org.id } })).toBe(1);

    // The route takes no company that is not a fresh import.
    const res = await page.request.post(`${ROUTE}/undo`, { data: { ids: [older.id] } });
    expect(await res.json()).toEqual({ removed: 0, kept: 1 });
  } finally {
    await cleanupOrg(org.id, [adminEmail]);
  }
});

test('INTERNSHIP never sees the mode and gets 403 vertical_mismatch; a MARKETING rep gets 403', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const internship = await prisma.organization.create({
    data: { name: `Import INT ${stamp}`, slug: `import-int-${stamp}`, vertical: 'INTERNSHIP' },
  });
  const marketing = await marketingOrg(`m-${stamp}`);
  const intAdminEmail = uniqueEmail('mkt-import-int-admin');
  const repEmail = uniqueEmail('mkt-import-rep');
  const intAdmin = await seedUser(intAdminEmail, PW, 'ADMIN', 'Internship Admin');
  await prisma.user.update({ where: { id: intAdmin.id }, data: { orgId: internship.id } });
  const rep = await seedUser(repEmail, PW, 'MENTOR', 'Marketing Rep');
  await prisma.user.update({ where: { id: rep.id }, data: { orgId: marketing.id } });

  const body = { text: readFileSync(FIXTURE, 'utf8') };
  try {
    await signInAndSettle(page, intAdminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/import');
    // The mentee importer is there, the marketing mode is not.
    await expect(page.getByPlaceholder(/fullName,email/)).toBeVisible();
    await expect(page.getByTestId('import-mode-marketing')).toHaveCount(0);
    await expect(page.getByTestId('marketing-import')).toHaveCount(0);
    const intRes = await page.request.post(ROUTE, { data: body });
    expect(intRes.status()).toBe(403);
    expect((await intRes.json()).code).toBe('vertical_mismatch');

    // A MARKETING MENTOR lands on /sales (#2580).
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAsFreshUser(page, repEmail, PW, '/sales');
    const repRes = await page.request.post(ROUTE, { data: { ...body, apply: true } });
    expect(repRes.status()).toBe(403);

    expect(await prisma.company.count({ where: { orgId: { in: [internship.id, marketing.id] } } })).toBe(0);
  } finally {
    await cleanupOrg(marketing.id, [repEmail]);
    await cleanupByEmail(intAdminEmail);
    await prisma.setting.deleteMany({ where: { orgId: internship.id } }).catch(() => {});
    await prisma.organization.delete({ where: { id: internship.id } }).catch(() => {});
  }
});

test('review fixes: the org default lead owner, one apply at a time, and an oversized body is 413', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await marketingOrg(`r-${stamp}`);
  const adminEmail = uniqueEmail('mkt-import-rv-admin');
  const repEmail = uniqueEmail('mkt-import-rv-rep');
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Review Admin');
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
  const rep = await seedUser(repEmail, PW, 'MENTOR', 'Default Rep');
  await prisma.user.update({ where: { id: rep.id }, data: { orgId: org.id } });
  // #2562's setting: the org's default lead owner is the rep.
  await prisma.setting.create({ data: { orgId: org.id, key: 'defaultLeadOwnerId', value: rep.id } });
  const lease = `marketing-import:${org.id}`;
  const text = readFileSync(FIXTURE, 'utf8');

  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, adminEmail, PW, '/admin');

    // No ownerId: the org default, not the signed-in admin — and the answer says so.
    const preview = await page.request.post(ROUTE, { data: { text } });
    expect(preview.status()).toBe(200);
    expect((await preview.json()).owner.id).toBe(rep.id);

    // Another apply holds the org's lease: an apply is refused, a preview is not.
    await prisma.jobLease.create({
      data: {
        name: lease,
        holder: 'e2e-other-run',
        acquiredAt: new Date(),
        renewedAt: new Date(),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        generation: 1,
      },
    });
    const blocked = await page.request.post(ROUTE, { data: { text, apply: true } });
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe('import_running');
    expect((await page.request.post(ROUTE, { data: { text } })).status()).toBe(200);
    expect(await prisma.company.count({ where: { orgId: org.id } })).toBe(0);

    // Once it expired, the apply runs, lands on the default owner, and hands the lease back.
    await prisma.jobLease.update({ where: { name: lease }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const applied = await page.request.post(ROUTE, { data: { text, apply: true } });
    expect(applied.status()).toBe(200);
    const relations = await prisma.mentorshipRelation.findMany({ where: { orgId: org.id }, select: { mentorId: true } });
    expect(relations).toHaveLength(5);
    for (const r of relations) expect(r.mentorId).toBe(rep.id);
    const row = await prisma.jobLease.findUnique({ where: { name: lease } });
    expect(row!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());

    // Past the character limit: 413, not a 400 and not a run.
    const huge = await page.request.post(ROUTE, { data: { text: 'x'.repeat(2_000_001) } });
    expect(huge.status()).toBe(413);
    expect((await huge.json()).code).toBe('file_too_large');
  } finally {
    await prisma.jobLease.deleteMany({ where: { name: lease } }).catch(() => {});
    await cleanupOrg(org.id, [adminEmail, repEmail]);
  }
});
