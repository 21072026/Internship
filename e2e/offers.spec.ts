import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, markSuperAdmin } from './helpers/db';
import { signInAndSettle, signInAsFreshUser } from './helpers/auth';
import { OFFER_COMPENSATION_FIELDS } from '../src/lib/offers';

// Offer management (#809): state machine, role scoping, the compensationNote
// sensitivity rule, audit trail, and the idempotent expiry cron.
test.afterAll(async () => {
  await prisma.$disconnect();
});

async function seedScenario(prefix: string) {
  const pw = 'OfferTestPass123!';
  const adminEmail = uniqueEmail(`${prefix}admin`);
  const mentorEmail = uniqueEmail(`${prefix}mentor`);
  const menteeEmail = uniqueEmail(`${prefix}mentee`);
  const admin = await seedUser(adminEmail, pw, 'ADMIN', 'Offer Admin');
  // It drives a platform-wide /api/cron job: the operator's trigger (#1575).
  await markSuperAdmin(adminEmail);
  const mentor = await seedUser(mentorEmail, pw, 'MENTOR', 'Offer Mentor');
  const mentee = await seedUser(menteeEmail, pw, 'MENTEE', 'Offer Mentee');
  const org = await prisma.organization.create({ data: { name: `Offer Org ${Date.now()}`, slug: `offer-${Date.now()}-${Math.round(Math.random() * 10000)}` } });
  await prisma.user.updateMany({ where: { id: { in: [admin.id, mentor.id, mentee.id] } }, data: { orgId: org.id } });
  const company = await prisma.company.create({ data: { name: `Offer Co ${Date.now()}`, orgId: org.id } });
  const relation = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, companyId: company.id, orgId: org.id },
  });

  return {
    pw,
    adminEmail,
    mentorEmail,
    menteeEmail,
    admin,
    mentor,
    mentee,
    company,
    org,
    relation,
    cleanup: async () => {
      await prisma.auditLog.deleteMany({ where: { targetId: { in: await prisma.offer.findMany({ where: { relationId: relation.id }, select: { id: true } }).then((os) => os.map((o) => o.id)) } } });
      await prisma.offer.deleteMany({ where: { relationId: relation.id } });
      await prisma.requisition.deleteMany({ where: { orgId: org.id } });
      await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
      await prisma.company.deleteMany({ where: { orgId: org.id } });
      await cleanupByEmail(menteeEmail);
      await cleanupByEmail(mentorEmail);
      await cleanupByEmail(adminEmail);
      await prisma.organization.deleteMany({ where: { id: org.id } });
    },
  };
}

test('admin creates and sends an offer via the wizard; mentee accepts it and sees a persistent state', async ({ page }) => {
  const s = await seedScenario('wiz');
  try {
    const otherCompany = await prisma.company.create({ data: { name: 'Other Offer Company', orgId: s.org.id } });
    const open = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title: 'Open Frontend Requisition', status: 'OPEN', openings: 1, requiredSkills: [] } });
    const closed = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title: 'Closed Requisition', status: 'FILLED', openings: 1, filled: 1, requiredSkills: [] } });
    const other = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: otherCompany.id, title: 'Other Company Requisition', status: 'OPEN', openings: 1, requiredSkills: [] } });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    await page.goto(`/admin/candidates/${s.mentee.id}`);
    await expect(page.getByTestId('offer-management-panel')).toBeVisible({ timeout: 10_000 });

    await page.getByTestId('offer-create-button').click();
    const modal = page.getByTestId('offer-wizard-modal');
    await expect(modal).toBeVisible();
    await modal.getByLabel('Position').fill('Frontend Developer');
    const requisitionSelect = modal.getByTestId('offer-requisition-select');
    await expect(requisitionSelect).toBeVisible();
    await expect(requisitionSelect.locator('option')).toHaveText(['No requisition', 'Open Frontend Requisition']);
    await expect(requisitionSelect).not.toContainText(closed.title);
    await expect(requisitionSelect).not.toContainText(other.title);
    await requisitionSelect.selectOption('');
    await requisitionSelect.selectOption(open.id);
    await modal.getByRole('button', { name: 'Next' }).click();
    await modal.getByRole('button', { name: 'Next' }).click();
    const sent = page.waitForResponse((r) => r.url().includes('/api/offers/') && r.request().method() === 'PATCH');
    await modal.getByRole('button', { name: 'Save and send' }).click();
    await sent;

    const offer = await prisma.offer.findFirstOrThrow({ where: { relationId: s.relation.id } });
    expect(offer.status).toBe('SENT');
    expect(offer.position).toBe('Frontend Developer');
    expect(offer.requisitionId).toBe(open.id);
    await expect(page.getByTestId(`offer-requisition-title-${offer.id}`)).toHaveText('Requisition (optional): Open Frontend Requisition');
    await expect(page.getByTestId(`offer-row-${offer.id}`)).not.toContainText(open.id);

    // Mentee sees the offer and accepts it.
    await signInAsFreshUser(page, s.menteeEmail, s.pw, '/portal');
    await expect(page.getByTestId('offer-card')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('offer-card')).toContainText('Frontend Developer');
    await page.getByTestId('offer-accept-button').click();
    const accepted = page.waitForResponse((r) => r.url().includes(`/api/offers/${offer.id}`) && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Yes, accept' }).click();
    await accepted;
    await expect(page.getByTestId('offer-card-decided')).toContainText('Offer accepted');

    // Persistent — reloading still shows the decided state, not the form again.
    await page.reload();
    await expect(page.getByTestId('offer-card-decided')).toContainText('Offer accepted');

    const after = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(after.status).toBe('ACCEPTED');
    expect(after.decidedById).toBe(s.mentee.id);

    const auditActions = (await prisma.auditLog.findMany({ where: { targetId: offer.id }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);
    expect(auditActions).toEqual(['offer.create', 'offer.send', 'offer.accept']);

    // The acceptance took the requisition's only seat (#1411/#1854): counted
    // once, FILLED, closed — in the same transaction as the offer itself.
    const filled = await prisma.requisition.findUniqueOrThrow({ where: { id: open.id } });
    expect(filled.filled).toBe(1);
    expect(filled.status).toBe('FILLED');
    expect(filled.closedAt).not.toBeNull();
    expect(after.requisitionCountedAt).not.toBeNull();
  } finally {
    await s.cleanup();
  }
});

test('offer create and draft edit validate requisitions and allow an optional cleared value', async ({ page }) => {
  const s = await seedScenario('reqvalidation');
  try {
    const otherCompany = await prisma.company.create({ data: { name: 'Validation Other Company', orgId: s.org.id } });
    const valid = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title: 'Valid Requisition', status: 'OPEN', openings: 1, requiredSkills: [] } });
    const wrongCompany = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: otherCompany.id, title: 'Wrong Company', status: 'OPEN', openings: 1, requiredSkills: [] } });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');

    const create = (requisitionId?: string | null) => page.request.post('/api/offers', { data: {
      relationId: s.relation.id, position: 'API-created role', ...(requisitionId === undefined ? {} : { requisitionId }),
    } });
    const validCreate = await create(valid.id);
    expect(validCreate.status()).toBe(201);
    const validOfferId = (await validCreate.json()).offer.id as string;
    expect((await create(null)).status()).toBe(201);
    expect((await create()).status()).toBe(201);

    const missingCreate = await create('missing-requisition-id');
    expect(missingCreate.status()).toBe(404);
    expect(await missingCreate.json()).toMatchObject({ code: 'requisition_not_found' });
    const mismatchCreate = await create(wrongCompany.id);
    expect(mismatchCreate.status()).toBe(400);
    expect(await mismatchCreate.json()).toMatchObject({ code: 'requisition_company_mismatch' });

    const validPatch = await page.request.patch(`/api/offers/${validOfferId}`, { data: { requisitionId: valid.id } });
    expect(validPatch.status()).toBe(200);
    const missingPatch = await page.request.patch(`/api/offers/${validOfferId}`, { data: { requisitionId: 'missing-requisition-id' } });
    expect(missingPatch.status()).toBe(404);
    expect(await missingPatch.json()).toMatchObject({ code: 'requisition_not_found' });
    const mismatchPatch = await page.request.patch(`/api/offers/${validOfferId}`, { data: { requisitionId: wrongCompany.id } });
    expect(mismatchPatch.status()).toBe(400);
    expect(await mismatchPatch.json()).toMatchObject({ code: 'requisition_company_mismatch' });
    const clearPatch = await page.request.patch(`/api/offers/${validOfferId}`, { data: { requisitionId: '' } });
    expect(clearPatch.status()).toBe(200);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: validOfferId } })).requisitionId).toBeNull();
  } finally {
    await s.cleanup();
  }
});

// WCAG 3.3.7 Redundant Entry (#2864): picking a requisition first carries its
// title into the empty Position field, and never overwrites one already typed.
test('the offer wizard takes the position from the chosen requisition', async ({ page }) => {
  const s = await seedScenario('reqprefill');
  try {
    const req = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title: 'Prefill Backend Requisition', status: 'OPEN', openings: 1, requiredSkills: [] } });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    await page.goto(`/admin/candidates/${s.mentee.id}`);
    await page.getByTestId('offer-create-button').click();
    const modal = page.getByTestId('offer-wizard-modal');
    const position = modal.getByLabel('Position');
    await expect(position).toHaveValue('');
    const select = modal.getByTestId('offer-requisition-select');
    await expect(select.locator('option')).toHaveText(['No requisition', req.title]);
    await select.selectOption(req.id);
    await expect(position).toHaveValue(req.title);

    await position.fill('Typed by hand');
    await select.selectOption('');
    await select.selectOption(req.id);
    await expect(position).toHaveValue('Typed by hand');
  } finally {
    await s.cleanup();
  }
});

test('mentee declines an offer with a reason and sees a persistent declined state', async ({ page }) => {
  const s = await seedScenario('decl');
  try {
    const offer = await prisma.offer.create({
      data: {
        orgId: s.org.id,
        relationId: s.relation.id,
        companyId: s.company.id,
        status: 'SENT',
        position: 'Backend Developer',
        sentAt: new Date(),
        createdById: s.admin.id,
      },
    });

    await signInAndSettle(page, s.menteeEmail, s.pw, '/portal');
    await expect(page.getByTestId('offer-card')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('offer-decline-button').click();
    await page.getByTestId('offer-decline-reason').selectOption('LOCATION');
    const declined = page.waitForResponse((r) => r.url().includes(`/api/offers/${offer.id}`) && r.request().method() === 'PATCH');
    await page.getByTestId('offer-decline-submit').click();
    await declined;
    await expect(page.getByTestId('offer-card-decided')).toContainText('Offer declined');

    const after = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(after.status).toBe('DECLINED');
    expect(after.declineReasonCode).toBe('LOCATION');

    const auditActions = (await prisma.auditLog.findMany({ where: { targetId: offer.id } })).map((a) => a.action);
    expect(auditActions).toContain('offer.decline');
  } finally {
    await s.cleanup();
  }
});

test('an invalid state transition is rejected with 400', async ({ page }) => {
  const s = await seedScenario('inv');
  try {
    const draft = await prisma.offer.create({
      data: { orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, status: 'DRAFT', position: 'QA Engineer', createdById: s.admin.id },
    });

    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    // DRAFT -> ACCEPTED is not a legal edge (only DRAFT -> SENT is).
    const res = await page.request.fetch(`/api/offers/${draft.id}`, {
      method: 'PATCH',
      data: { action: 'accept' },
    });
    expect(res.status()).toBe(400);

    const unchanged = await prisma.offer.findUniqueOrThrow({ where: { id: draft.id } });
    expect(unchanged.status).toBe('DRAFT');
  } finally {
    await s.cleanup();
  }
});

test('a mentee cannot read another mentee\'s offer', async ({ page }) => {
  const s = await seedScenario('idor');
  const otherMenteeEmail = uniqueEmail('idorother');
  // Same org on purpose: this is the IDOR check inside a tenant (403); another
  // org's offer reads as 404 since #3598 (offers-tenant-scope.spec.ts).
  await seedUser(otherMenteeEmail, s.pw, 'MENTEE', 'Other Mentee', { orgId: s.org.id });
  try {
    const offer = await prisma.offer.create({
      data: { orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, status: 'SENT', position: 'Data Analyst', sentAt: new Date(), createdById: s.admin.id },
    });

    await signInAndSettle(page, otherMenteeEmail, s.pw, '/portal');
    const res = await page.request.get(`/api/offers/${offer.id}`);
    expect(res.status()).toBe(403);

    const list = await page.request.get('/api/offers');
    expect(list.status()).toBe(200);
    const body = await list.json();
    expect((body.offers as { id: string }[]).some((o) => o.id === offer.id)).toBe(false);
  } finally {
    await cleanupByEmail(otherMenteeEmail);
    await s.cleanup();
  }
});

test('a mentee cannot list a DRAFT offer by asking for it explicitly', async ({ page }) => {
  const s = await seedScenario('draftfilter');
  try {
    const draft = await prisma.offer.create({
      data: {
        orgId: s.org.id,
        relationId: s.relation.id,
        companyId: s.company.id,
        status: 'DRAFT',
        position: 'Unsent Role',
        compensationNote: 'draft-only-compensation',
        createdById: s.admin.id,
      },
    });

    await signInAndSettle(page, s.menteeEmail, s.pw, '/portal');

    // The role filter must win over the query string: ?status=DRAFT used to
    // skip the not-DRAFT guard and leak the admin's unsent staging offer.
    const res = await page.request.get('/api/offers?status=DRAFT');
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect((JSON.parse(body).offers as { id: string }[]).some((o) => o.id === draft.id)).toBe(false);
    expect(body).not.toContain('draft-only-compensation');
  } finally {
    await s.cleanup();
  }
});

test('an unauthorized/other role never receives compensationNote in the response body', async ({ page }) => {
  const s = await seedScenario('comp');
  const companyEmail = uniqueEmail('compuser');
  const companyUser = await prisma.user.create({
    data: { email: companyEmail, password: await bcrypt.hash(s.pw, 10), role: 'COMPANY', fullName: 'Comp Observer', companyId: s.company.id, orgId: s.org.id, skills: [] },
  });
  try {
    const offer = await prisma.offer.create({
      data: {
        orgId: s.org.id,
        relationId: s.relation.id,
        companyId: s.company.id,
        status: 'SENT',
        position: 'Platform Engineer',
        compensationNote: 'Base 45k + equity — do not leak this',
        // The structured figures (#1851) ride the same rule as the note.
        currency: 'EUR',
        baseAmountMinor: 4_500_000,
        basePeriod: 'YEARLY',
        signingBonusMinor: 123_456,
        otherBonusMinor: 65_432,
        equityNote: '0.05 % VSOP — do not leak this either',
        hoursPerWeek: 40,
        contractType: 'PERMANENT',
        sentAt: new Date(),
        createdById: s.admin.id,
      },
    });

    // COMPANY may see the offer (it's theirs) but must never get compensationNote
    // — nor any of the structured compensation columns (#1851): the list in
    // src/lib/offers.ts is what the routes select from, so this asserts over
    // that list, and a column added to the schema but not to it fails here.
    await signInAndSettle(page, companyEmail, s.pw, '/company');
    const res = await page.request.get(`/api/offers/${offer.id}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.offer.position).toBe('Platform Engineer');
    for (const field of OFFER_COMPENSATION_FIELDS) expect(body.offer).not.toHaveProperty(field);
    expect(JSON.stringify(body)).not.toContain('do not leak this');
    expect(JSON.stringify(body)).not.toContain('4500000');
    expect(JSON.stringify(body)).not.toContain('123456');

    const listRes = await page.request.get('/api/offers');
    const listBody = await listRes.json();
    for (const o of listBody.offers) for (const field of OFFER_COMPENSATION_FIELDS) expect(o).not.toHaveProperty(field);

    // The mentee it belongs to IS authorized to see it (they need it to decide).
    await signInAsFreshUser(page, s.menteeEmail, s.pw, '/portal');
    const menteeRes = await page.request.get(`/api/offers/${offer.id}`);
    expect(menteeRes.status()).toBe(200);
    const menteeBody = await menteeRes.json();
    expect(menteeBody.offer.compensationNote).toBe('Base 45k + equity — do not leak this');
    expect(menteeBody.offer.baseAmountMinor).toBe(4_500_000);
    expect(menteeBody.offer.currency).toBe('EUR');
    expect(menteeBody.offer.contractType).toBe('PERMANENT');
    // And the portal card renders the figures, not just the note.
    await page.goto('/portal');
    const summary = page.getByTestId('offer-card-compensation');
    await expect(summary).toBeVisible({ timeout: 15_000 });
    await expect(summary).toContainText('€45,000.00');
    await expect(summary).toContainText('per year');
    await expect(summary).toContainText('40 h/week');
  } finally {
    await prisma.user.deleteMany({ where: { id: companyUser.id } });
    await s.cleanup();
  }
});

test('a company with no companyId gets 403, not a query against null', async ({ page }) => {
  const companyEmail = uniqueEmail('nocompany');
  const orphanCompanyUser = await prisma.user.create({
    data: { email: companyEmail, password: await bcrypt.hash('OfferTestPass123!', 10), role: 'COMPANY', fullName: 'No Company', companyId: null, skills: [] },
  });
  try {
    await signInAndSettle(page, companyEmail, 'OfferTestPass123!', '/company');
    const res = await page.request.get('/api/offers');
    expect(res.status()).toBe(403);
  } finally {
    await prisma.user.deleteMany({ where: { id: orphanCompanyUser.id } });
  }
});

test('admin can withdraw a sent offer', async ({ page }) => {
  const s = await seedScenario('wd');
  try {
    const offer = await prisma.offer.create({
      data: { orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, status: 'SENT', position: 'DevOps Engineer', sentAt: new Date(), createdById: s.admin.id },
    });

    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    await page.goto(`/admin/candidates/${s.mentee.id}`);
    const row = page.getByTestId(`offer-row-${offer.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    // The card is a third of a laptop's width: the letter and the history went
    // under the card beside it, where nobody could press them.
    const right = (box: typeof row) => box.evaluate((el) => el.getBoundingClientRect().right);
    const edge = await right(row);
    for (const control of await row.locator('a, button').all()) expect(await right(control)).toBeLessThanOrEqual(edge);
    await page.getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    const withdrawn = page.waitForResponse((r) => r.url().includes(`/api/offers/${offer.id}`) && r.request().method() === 'PATCH');
    await page.getByTestId('confirm-dialog-confirm').click();
    await withdrawn;

    const after = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(after.status).toBe('WITHDRAWN');
    // The candidate was asked to decide, so they hear it is gone; the admin did it.
    const toldOf = (userId: string) => prisma.notification.count({ where: { userId, type: { startsWith: 'offer_withdrawn.' } } });
    await expect.poll(() => toldOf(s.mentee.id)).toBe(1);
    expect(await toldOf(s.admin.id)).toBe(0);

    // The same terms again: a new draft, the withdrawn one stays as it is.
    await page.getByTestId(`offer-again-${offer.id}`).click();
    const wizard = page.getByRole('dialog');
    await expect(wizard.locator('input[value="DevOps Engineer"]')).toBeVisible();
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    // A decide-by day that is over would expire the offer the same night.
    await wizard.getByLabel('Decision deadline').fill('2020-01-01');
    await expect(wizard.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await wizard.getByLabel('Decision deadline').fill('');
    await wizard.getByRole('button', { name: 'Next', exact: true }).click();
    await wizard.getByRole('button', { name: 'Save as draft' }).click();
    const draft = () => prisma.offer.findFirst({ where: { relationId: s.relation.id, status: 'DRAFT' } });
    await expect.poll(async () => (await draft())?.position).toBe('DevOps Engineer');
    const { id } = (await draft())!;
    await prisma.offer.update({ where: { id }, data: { expiresAt: new Date('2020-01-01') } });
    const stale = await page.request.patch(`/api/offers/${id}`, { data: { action: 'send' } });
    expect([stale.status(), (await stale.json()).code]).toEqual([400, 'offer_expiry_past']);
  } finally {
    await s.cleanup();
  }
});

test('an offer can still be answered on its "decide by" day: the expiry cron leaves it alone', async ({ page }) => {
  const s = await seedScenario('lastday');
  try {
    const offer = await prisma.offer.create({
      data: {
        orgId: s.org.id,
        relationId: s.relation.id,
        companyId: s.company.id,
        status: 'SENT',
        position: 'Last Day Engineer',
        sentAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        // What the date field stores: the midnight today starts with.
        expiresAt: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`),
        createdById: s.admin.id,
      },
    });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    expect((await page.request.get('/api/cron')).status()).toBe(200);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe('SENT');
  } finally {
    await s.cleanup();
  }
});

test('the expiry cron transitions a due offer exactly once across two runs', async ({ page }) => {
  const s = await seedScenario('exp');
  try {
    const offer = await prisma.offer.create({
      data: {
        orgId: s.org.id,
        relationId: s.relation.id,
        companyId: s.company.id,
        status: 'SENT',
        position: 'Site Reliability Engineer',
        sentAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        createdById: s.admin.id,
      },
    });

    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    const first = await page.request.get('/api/cron');
    expect(first.status()).toBe(200);
    const second = await page.request.get('/api/cron');
    expect(second.status()).toBe(200);

    const after = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(after.status).toBe('EXPIRED');

    const expireLogs = await prisma.auditLog.findMany({ where: { targetId: offer.id, action: 'offer.expire' } });
    expect(expireLogs).toHaveLength(1);

    const notifications = await prisma.notification.findMany({ where: { userId: s.admin.id, type: 'offer_expired.admin' } });
    expect(notifications).toHaveLength(1);

    // The cron is a writer too (#1998): one `offer.expired`, raised by the system.
    const raised = await prisma.domainEvent.findMany({ where: { name: 'offer.expired', subjectId: offer.id } });
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ actorType: 'system', actorId: null });
    expect(raised[0].payload).toEqual({ offerId: offer.id, applicationId: null, requisitionId: null });
  } finally {
    await s.cleanup();
  }
});

// #1411/#1854 — an accepted offer fills its requisition. The counter is the
// "how many roles are still open" number, so the properties that matter are
// the ones a hand-kept counter got wrong: exactly one per acceptance, never
// past `openings`, and never at the candidate's expense.
test('accepted offers fill a requisition: once each, never past openings, and a full one never blocks the candidate', async ({ page }) => {
  const s = await seedScenario('reqfill');
  const sentOffer = (requisitionId: string | null, position: string) =>
    prisma.offer.create({
      data: {
        orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, requisitionId,
        position, status: 'SENT', sentAt: new Date(), createdById: s.admin.id,
      },
    });
  try {
    const req = await prisma.requisition.create({
      data: { orgId: s.org.id, companyId: s.company.id, title: 'Three Seats', status: 'OPEN', openings: 3, requiredSkills: [] },
    });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    const accept = (id: string) => page.request.patch(`/api/offers/${id}`, { data: { action: 'accept' } });

    // One acceptance, one seat; the requisition stays open below capacity.
    const first = await sentOffer(req.id, 'Seat one');
    expect((await accept(first.id)).status()).toBe(200);
    let row = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } });
    expect(row.filled).toBe(1);
    expect(row.status).toBe('OPEN');
    expect(row.closedAt).toBeNull();

    // A replayed accept is refused by the state machine and counts nothing.
    expect((await accept(first.id)).status()).toBe(400);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).filled).toBe(1);

    // An offer with no requisition touches no counter.
    const unlinked = await sentOffer(null, 'No requisition');
    expect((await accept(unlinked.id)).status()).toBe(200);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: unlinked.id } })).requisitionCountedAt).toBeNull();

    // Three offers race for the last two seats: exactly two count, the
    // requisition flips to FILLED once, and all three candidates are ACCEPTED.
    const racers = await Promise.all([sentOffer(req.id, 'Race A'), sentOffer(req.id, 'Race B'), sentOffer(req.id, 'Race C')]);
    const statuses = await Promise.all(racers.map((o) => accept(o.id).then((r) => r.status())));
    expect(statuses).toEqual([200, 200, 200]);
    row = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } });
    expect(row.filled).toBe(3);
    expect(row.status).toBe('FILLED');
    expect(row.closedAt).not.toBeNull();
    const decided = await prisma.offer.findMany({ where: { id: { in: racers.map((o) => o.id) } } });
    expect(decided.every((o) => o.status === 'ACCEPTED')).toBe(true);
    expect(decided.filter((o) => o.requisitionCountedAt !== null)).toHaveLength(2);
    // The bus (#1998): every acceptance is announced, the requisition fills once.
    expect(await prisma.domainEvent.count({ where: { name: 'offer.accepted', subjectId: { in: racers.map((o) => o.id) } } })).toBe(3);
    const filledEvents = await prisma.domainEvent.findMany({ where: { name: 'requisition.filled', subjectId: req.id } });
    expect(filledEvents).toHaveLength(1);
    expect(racers.map((o) => o.id)).toContain((filledEvents[0].payload as { offerId: string }).offerId);

    // The refused count is on the record, where the admin reads the offer's history.
    const refused = decided.find((o) => o.requisitionCountedAt === null)!;
    const refusedAudit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: refused.id, action: 'offer.accept' } });
    expect(refusedAudit.detail).toContain('full — not counted');

    // A cancelled requisition takes no seats either.
    const cancelled = await prisma.requisition.create({
      data: { orgId: s.org.id, companyId: s.company.id, title: 'Cancelled', status: 'CANCELLED', openings: 2, requiredSkills: [] },
    });
    const late = await sentOffer(cancelled.id, 'Too late');
    expect((await accept(late.id)).status()).toBe(200);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: cancelled.id } })).filled).toBe(0);
  } finally {
    await s.cleanup();
  }
});

// #1854 — the candidate's application for the offer's requisition reaches
// HIRED in the acceptance's own transaction, through the one stage writer: one
// step from OFFER, two true ones from INTERVIEW (the accepted offer was
// extended), and nothing invented from earlier in the funnel.
test('an accepted offer hires the candidate\'s application for its requisition; nothing earlier in the funnel is invented', async ({ page }) => {
  const s = await seedScenario('apphired');
  const requisition = (title: string) =>
    prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title, status: 'OPEN', openings: 2, requiredSkills: [] } });
  const application = (requisitionId: string, stage: string) =>
    prisma.application.create({ data: { orgId: s.org.id, requisitionId, menteeId: s.mentee.id, companyId: s.company.id, stage } });
  const sentOffer = (requisitionId: string, position: string) =>
    prisma.offer.create({
      data: {
        orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, requisitionId,
        position, status: 'SENT', sentAt: new Date(), createdById: s.admin.id,
      },
    });
  const trail = (applicationId: string) =>
    prisma.applicationEvent
      .findMany({ where: { applicationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
      .then((rows) => rows.map((e) => [e.fromStage, e.toStage, e.actorId, e.note]));
  try {
    const [atOfferReq, atInterviewReq, shortlistedReq] = await Promise.all([
      requisition('At offer'),
      requisition('At interview'),
      requisition('Shortlisted only'),
    ]);
    const atOffer = await application(atOfferReq.id, 'OFFER');
    const atInterview = await application(atInterviewReq.id, 'INTERVIEW');
    const shortlisted = await application(shortlistedReq.id, 'SHORTLISTED');

    await signInAsFreshUser(page, s.menteeEmail, s.pw, '/portal');
    const accept = (id: string) => page.request.patch(`/api/offers/${id}`, { data: { action: 'accept' } });

    const offerA = await sentOffer(atOfferReq.id, 'From offer');
    expect((await accept(offerA.id)).status()).toBe(200);
    expect(await prisma.application.findUniqueOrThrow({ where: { id: atOffer.id } })).toMatchObject({ stage: 'HIRED', status: 'HIRED' });
    expect((await prisma.application.findUniqueOrThrow({ where: { id: atOffer.id } })).decidedAt).not.toBeNull();
    expect(await trail(atOffer.id)).toEqual([['OFFER', 'HIRED', null, 'offer accepted']]);
    const auditA = await prisma.auditLog.findFirstOrThrow({ where: { targetId: offerA.id, action: 'offer.accept' } });
    expect(auditA.detail).toContain(`application ${atOffer.id} OFFER → HIRED`);

    const offerB = await sentOffer(atInterviewReq.id, 'From interview');
    expect((await accept(offerB.id)).status()).toBe(200);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: atInterview.id } })).stage).toBe('HIRED');
    expect(await trail(atInterview.id)).toEqual([
      ['INTERVIEW', 'OFFER', null, 'offer accepted'],
      ['OFFER', 'HIRED', null, 'offer accepted'],
    ]);

    // A shortlist is not an interview: the acceptance stands, the application stays.
    const offerC = await sentOffer(shortlistedReq.id, 'From shortlist');
    expect((await accept(offerC.id)).status()).toBe(200);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: offerC.id } })).status).toBe('ACCEPTED');
    expect((await prisma.application.findUniqueOrThrow({ where: { id: shortlisted.id } })).stage).toBe('SHORTLISTED');
    expect(await trail(shortlisted.id)).toEqual([]);
  } finally {
    await s.cleanup();
  }
});

test('sending an offer moves the interviewed candidate\'s application to the offer stage, and no other', async ({ page }) => {
  const s = await seedScenario('appoffer');
  const draftFor = async (stage: string) => {
    const requisition = await prisma.requisition.create({ data: { orgId: s.org.id, companyId: s.company.id, title: `Role ${stage}`, status: 'OPEN', openings: 1, requiredSkills: [] } });
    const application = await prisma.application.create({ data: { orgId: s.org.id, requisitionId: requisition.id, menteeId: s.mentee.id, companyId: s.company.id, stage } });
    const offer = await prisma.offer.create({ data: { orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, requisitionId: requisition.id, position: `Role ${stage}`, status: 'DRAFT', createdById: s.admin.id } });
    return { application, offer };
  };
  try {
    const interviewed = await draftFor('INTERVIEW');
    const shortlisted = await draftFor('SHORTLISTED');
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    for (const { offer } of [interviewed, shortlisted]) {
      expect((await page.request.patch(`/api/offers/${offer.id}`, { data: { action: 'send' } })).status()).toBe(200);
      expect((await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe('SENT');
    }
    expect((await prisma.application.findUniqueOrThrow({ where: { id: interviewed.application.id } })).stage).toBe('OFFER');
    const events = await prisma.applicationEvent.findMany({ where: { applicationId: interviewed.application.id } });
    expect(events.map((e) => [e.fromStage, e.toStage, e.actorId, e.note])).toEqual([['INTERVIEW', 'OFFER', s.admin.id, 'offer sent']]);
    // A shortlist is not an interview: the offer goes out, the application stays.
    expect((await prisma.application.findUniqueOrThrow({ where: { id: shortlisted.application.id } })).stage).toBe('SHORTLISTED');
  } finally {
    await s.cleanup();
  }
});

test('a draft left alone for a day waits on the hiring desk, and can be deleted; a sent offer cannot', async ({ page }) => {
  const s = await seedScenario('draftdesk');
  const make = (status: string, updatedAt: Date) =>
    prisma.offer.create({ data: { orgId: s.org.id, relationId: s.relation.id, companyId: s.company.id, position: `Desk ${status}`, status, sentAt: status === 'SENT' ? new Date() : null, createdById: s.admin.id, updatedAt } });
  try {
    const draft = await make('DRAFT', new Date(Date.now() - 3 * 86_400_000));
    await make('DRAFT', new Date());
    const sent = await make('SENT', new Date());
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    const waiting = async () => (await (await page.request.get('/api/admin/hiring/queues')).json()).queues.offerDrafts;
    const href = `/admin/candidates/${s.mentee.id}#offers`;
    expect(await waiting()).toMatchObject({ total: 1, items: [{ id: draft.id, daysWaiting: 3, href }] });

    await page.goto(href);
    // The record loads after the page: the address still ends at its section.
    await expect(page.getByTestId('offer-create-button')).toBeInViewport();
    await page.getByTestId(`offer-discard-${draft.id}`).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete draft' }).click();
    await expect(page.getByTestId(`offer-row-${draft.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`offer-row-${sent.id}`)).toBeVisible();
    await expect(page.getByTestId(`offer-discard-${sent.id}`)).toHaveCount(0);
    expect(await prisma.offer.count({ where: { id: draft.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { targetId: draft.id, action: 'offer.discard' } })).toBe(1);
    expect((await waiting()).total).toBe(0);
    expect((await page.request.delete(`/api/offers/${sent.id}`)).status()).toBe(400);
  } finally {
    await s.cleanup();
  }
});

test('a link to the offers of a candidate ends there on a phone, below the cards that load later', async ({ page }) => {
  const s = await seedScenario('phonelink');
  try {
    await page.setViewportSize({ width: 390, height: 800 });
    await signInAndSettle(page, s.adminEmail, s.pw, '/admin');
    // The timeline sits above the offers on a phone and answers last.
    await page.route('**/timeline**', async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
    await page.goto(`/admin/candidates/${s.mentee.id}#offers`);
    await page.waitForResponse((r) => r.url().includes('/timeline'));
    await expect(page.getByTestId('offer-create-button')).toBeInViewport();
  } finally {
    await s.cleanup();
  }
});
