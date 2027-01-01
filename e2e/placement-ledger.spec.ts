import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle, signInViaApi } from './helpers/auth';

// The placement ledger (#1765, docs/placements.md). A move into the org's hire
// stage stamps exactly one Placement — through the `placement` subscriber on
// the job worker, so the assertions poll — with company, mentor and source
// attributed; a move back out marks it reversed and deletes nothing; a custom
// pipeline's own hire stage counts; and the invoice state moves only along the
// rule, with an audit row.

const PW = 'PlacementLedger123!';
// The worker ticks every 5 s and takes 8 jobs at a time, oldest first. Alone,
// a subscriber job lands within a couple of ticks; in a full-suite shard it
// queues behind every earlier spec's subscriber jobs, and run 41163479357 saw
// ~30 s. Same 60 s ceiling as the other worker-driven specs (api-v1-imports,
// automation-builder).
const POLL = { timeout: 60_000, intervals: [500, 1000, 2000] };

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function seed(prefix: string, opts: { customPipeline?: boolean; attribution?: string } = {}) {
  const stamp = `${Date.now()}-${Math.round(Math.random() * 1e4)}`;
  const org = await prisma.organization.create({ data: { name: `PL ${prefix} ${stamp}`, slug: `pl-${prefix}-${stamp}` } });
  if (opts.customPipeline) {
    await prisma.pipelineStage.createMany({
      data: ['SOURCED', 'OFFERED', 'PLACED'].map((key, i) => ({
        orgId: org.id, key, label: key, order: i, isTerminal: i === 2, isOffPath: false,
      })),
    });
  }
  const source = await prisma.source.create({ data: { orgId: org.id, name: `PL Source ${stamp}` } });
  const company = await prisma.company.create({ data: { orgId: org.id, name: `Acme Placements ${stamp}` } });
  const adminEmail = uniqueEmail(`pl-${prefix}-admin`);
  const mentorEmail = uniqueEmail(`pl-${prefix}-mentor`);
  const menteeEmail = uniqueEmail(`pl-${prefix}-mentee`);
  await seedUser(adminEmail, PW, 'ADMIN', 'PL Admin', org.id);
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'PL Mentor', org.id);
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'PL Mentee', org.id);
  await prisma.user.update({ where: { id: mentee.id }, data: { sourceId: source.id } });
  const relation = await prisma.mentorshipRelation.create({
    data: {
      orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: company.id,
      pipelineStatus: opts.customPipeline ? 'OFFERED' : 'HIREABLE_600',
      employmentAttribution: opts.attribution ?? null,
    },
  });
  return {
    org, mentor, mentee, relation, source, company, adminEmail,
    cleanup: async () => {
      const placements = await prisma.placement.findMany({ where: { relationId: relation.id }, select: { id: true } });
      await prisma.auditLog.deleteMany({ where: { targetId: { in: placements.map((p) => p.id) } } });
      await prisma.activityLog.deleteMany({ where: { targetId: { in: [relation.id, ...placements.map((p) => p.id)] } } });
      await prisma.placement.deleteMany({ where: { relationId: relation.id } });
      await prisma.statusChange.deleteMany({ where: { relationId: relation.id } });
      await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
      for (const e of [menteeEmail, mentorEmail, adminEmail]) await cleanupByEmail(e);
      await prisma.company.deleteMany({ where: { id: company.id } });
      await prisma.source.deleteMany({ where: { id: source.id } });
      await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
    },
  };
}

const placementOf = (relationId: string) => prisma.placement.findUnique({ where: { relationId } });

test('a hire stamps one attributed placement; leaving the stage reverses it, returning reinstates it', async ({ request }) => {
  // Three worker round-trips in one test, each up to POLL.timeout.
  test.setTimeout(240_000);
  const s = await seed('stamp');
  try {
    expect((await signInViaApi(request, s.adminEmail, PW)).ok).toBe(true);
    const hire = await request.put(`/api/mentorship/${s.relation.id}`, { data: { pipelineStatus: 'HIRED_660' } });
    expect(hire.status()).toBe(200);

    await expect.poll(async () => (await placementOf(s.relation.id))?.id ?? null, POLL).not.toBeNull();
    const placed = (await placementOf(s.relation.id))!;
    expect(placed).toMatchObject({
      orgId: s.org.id,
      menteeId: s.mentee.id,
      companyId: s.company.id,
      creditedMentorId: s.mentor.id,
      sourceId: s.source.id,
      attribution: 'THROUGH_US',
      invoiceState: 'INVOICEABLE',
      reversedAt: null,
    });
    // It observes: the stamp moved no stage.
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: s.relation.id } })).pipelineStatus).toBe('HIRED_660');

    // Listed on the ledger.
    const list = await request.get('/api/admin/placements');
    expect(list.status()).toBe(200);
    expect((await list.json()).placements.map((p: { id: string }) => p.id)).toContain(placed.id);

    // Back out of the hire stage: reversed, not deleted.
    expect((await request.put(`/api/mentorship/${s.relation.id}`, { data: { pipelineStatus: 'HIREABLE_600' } })).status()).toBe(200);
    await expect.poll(async () => (await placementOf(s.relation.id))?.reversedAt ?? null, POLL).not.toBeNull();
    expect(await prisma.placement.count({ where: { relationId: s.relation.id } })).toBe(1);
    // Hidden from the live ledger, shown on request.
    expect((await (await request.get('/api/admin/placements')).json()).placements.map((p: { id: string }) => p.id)).not.toContain(placed.id);
    expect((await (await request.get('/api/admin/placements?includeReversed=1')).json()).placements.map((p: { id: string }) => p.id)).toContain(placed.id);

    // And in again: the same row, reinstated.
    expect((await request.put(`/api/mentorship/${s.relation.id}`, { data: { pipelineStatus: 'HIRED_660' } })).status()).toBe(200);
    await expect.poll(async () => {
      const row = await placementOf(s.relation.id);
      return row ? row.reversedAt === null : 'missing';
    }, POLL).toBe(true);
    expect((await placementOf(s.relation.id))!.id).toBe(placed.id);
  } finally {
    await s.cleanup();
  }
});

test('a custom pipeline stamps on its own hire stage, and a self-found job is not invoiceable', async ({ request }) => {
  // One worker round-trip of up to POLL.timeout, past the 60 s default.
  test.setTimeout(120_000);
  const s = await seed('custom', { customPipeline: true, attribution: 'SELF_FOUND' });
  try {
    expect((await signInViaApi(request, s.adminEmail, PW)).ok).toBe(true);
    expect((await request.put(`/api/mentorship/${s.relation.id}`, { data: { pipelineStatus: 'PLACED' } })).status()).toBe(200);
    await expect.poll(async () => (await placementOf(s.relation.id))?.id ?? null, POLL).not.toBeNull();
    expect(await placementOf(s.relation.id)).toMatchObject({ attribution: 'SELF_FOUND', feeModel: 'NONE', invoiceState: 'NOT_INVOICEABLE' });

    const id = (await placementOf(s.relation.id))!.id;
    const refused = await request.patch(`/api/admin/placements/${id}`, { data: { invoiceState: 'INVOICED', invoiceRef: 'INV-1' } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).code).toBe('not_allowed');
  } finally {
    await s.cleanup();
  }
});

test('a placement follows a corrected attribution and company, until it is invoiced (#4786)', async ({ request }) => {
  const s = await seed('correct');
  const second = await prisma.company.create({ data: { orgId: s.org.id, name: 'Acme Second' } });
  try {
    await prisma.mentorshipRelation.update({ where: { id: s.relation.id }, data: { pipelineStatus: 'HIRED_660' } });
    expect((await signInViaApi(request, s.adminEmail, PW)).ok).toBe(true);
    const put = async (data: Record<string, unknown>) =>
      expect((await request.put(`/api/mentorship/${s.relation.id}`, { data })).status()).toBe(200);

    // Hired before the ledger knew it: an edit never stamps a hire with today's date.
    await put({ companyId: second.id });
    expect(await placementOf(s.relation.id)).toBeNull();

    const { id } = await prisma.placement.create({
      data: { orgId: s.org.id, relationId: s.relation.id, menteeId: s.mentee.id, placedAt: new Date('2026-10-01'), attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE' },
    });
    await put({ employmentAttribution: 'SELF_FOUND' });
    expect(await placementOf(s.relation.id)).toMatchObject({ attribution: 'SELF_FOUND', invoiceState: 'NOT_INVOICEABLE', feeModel: 'NONE', companyId: second.id, placedAt: new Date('2026-10-01') });
    await put({ employmentAttribution: 'THROUGH_US', companyId: s.company.id });
    expect(await placementOf(s.relation.id)).toMatchObject({ attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE', feeModel: null, companyId: s.company.id });

    // Coaching is no placement: the row is reversed, and back when it is put right.
    await put({ kind: 'COACHING' });
    expect((await placementOf(s.relation.id))!.reversedAt).not.toBeNull();
    await put({ kind: 'PLACEMENT' });
    expect((await placementOf(s.relation.id))!.reversedAt).toBeNull();

    await prisma.placement.update({ where: { id }, data: { invoiceState: 'INVOICED', invoiceRef: 'INV-7' } });
    await put({ employmentAttribution: 'SELF_FOUND', companyId: second.id });
    expect(await placementOf(s.relation.id)).toMatchObject({ attribution: 'THROUGH_US', invoiceState: 'INVOICED', companyId: s.company.id });
  } finally {
    await s.cleanup();
    await prisma.company.deleteMany({ where: { id: second.id } });
  }
});

test('invoice state: a reference is required, the change is audited, another org’s id is 404', async ({ request }) => {
  const s = await seed('invoice');
  const other = await seed('other');
  try {
    const placement = await prisma.placement.create({
      data: { orgId: s.org.id, relationId: s.relation.id, menteeId: s.mentee.id, placedAt: new Date(), invoiceState: 'INVOICEABLE' },
    });
    const foreign = await prisma.placement.create({
      data: { orgId: other.org.id, relationId: other.relation.id, menteeId: other.mentee.id, placedAt: new Date(), invoiceState: 'INVOICEABLE' },
    });
    expect((await signInViaApi(request, s.adminEmail, PW)).ok).toBe(true);

    const noRef = await request.patch(`/api/admin/placements/${placement.id}`, { data: { invoiceState: 'INVOICED' } });
    expect(noRef.status()).toBe(400);
    expect((await noRef.json()).code).toBe('invoice_ref_required');

    const ok = await request.patch(`/api/admin/placements/${placement.id}`, { data: { invoiceState: 'INVOICED', invoiceRef: 'INV-2026-001' } });
    expect(ok.status()).toBe(200);
    expect(await prisma.placement.findUniqueOrThrow({ where: { id: placement.id } })).toMatchObject({ invoiceState: 'INVOICED', invoiceRef: 'INV-2026-001' });
    expect(await prisma.auditLog.count({ where: { action: 'PLACEMENT_INVOICE_STATE', targetId: placement.id, orgId: s.org.id } })).toBe(1);

    expect((await request.patch(`/api/admin/placements/${foreign.id}`, { data: { invoiceState: 'WAIVED' } })).status()).toBe(404);
    expect((await prisma.placement.findUniqueOrThrow({ where: { id: foreign.id } })).invoiceState).toBe('INVOICEABLE');
  } finally {
    await s.cleanup();
    await other.cleanup();
  }
});

test('the ledger screen lists a placement and marks it invoiced', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await seed('ui');
  try {
    await prisma.placement.create({
      data: {
        orgId: s.org.id, relationId: s.relation.id, menteeId: s.mentee.id, companyId: s.company.id,
        placedAt: new Date(), attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE',
      },
    });
    await signInAndSettle(page, s.adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/placements');
    const row = page.getByTestId(`placement-row-${s.relation.id}`);
    await expect(row).toBeVisible();
    await expect(row.getByText(s.company.name, { exact: true })).toBeVisible();
    await row.getByTestId('placement-action-INVOICED').click();
    await page.getByTestId('confirm-dialog-input').fill('INV-UI-1');
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(row.getByTestId('placement-invoice-state')).toHaveText(/Invoiced/);
    await expect(row.getByText('INV-UI-1')).toBeVisible();
  } finally {
    await s.cleanup();
  }
});

test('the ledger names the hires nobody answered for and takes the answer in the row', async ({ page }) => {
  const s = await seed('unstated');
  try {
    await prisma.mentorshipRelation.update({ where: { id: s.relation.id }, data: { pipelineStatus: 'HIRED_660' } });
    await prisma.placement.create({
      data: { orgId: s.org.id, relationId: s.relation.id, menteeId: s.mentee.id, companyId: s.company.id, placedAt: new Date(), attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE' },
    });
    await signInAndSettle(page, s.adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/placements');
    await page.getByTestId('placements-filter-attribution').selectOption('UNSTATED');
    const row = page.getByTestId(`placement-row-${s.relation.id}`);
    await row.getByTestId('placement-state-attribution').selectOption('SELF_FOUND');
    // Answered, so it leaves this filter; its row is no longer invoiceable.
    await expect(row).toHaveCount(0);
    expect(await placementOf(s.relation.id)).toMatchObject({ attribution: 'SELF_FOUND', invoiceState: 'NOT_INVOICEABLE' });
    await page.getByTestId('placements-filter-attribution').selectOption('');
    await expect(row).toContainText('Found it themselves');
    await expect(row.getByTestId('placement-state-attribution')).toHaveCount(0);
  } finally {
    await s.cleanup();
  }
});

test('several hires go on one invoice, and a row that may not move is skipped', async ({ page }) => {
  const s = await seed('bulk');
  const other = await prisma.mentorshipRelation.create({
    data: { orgId: s.org.id, mentorId: s.mentor.id, menteeId: s.mentee.id, companyId: s.company.id, status: 'COMPLETED', pipelineStatus: 'HIRED_660', employmentAttribution: 'THROUGH_US' },
  });
  try {
    for (const relationId of [s.relation.id, other.id]) {
      await prisma.placement.create({
        data: { orgId: s.org.id, relationId, menteeId: s.mentee.id, companyId: s.company.id, placedAt: new Date(), attribution: 'THROUGH_US', invoiceState: 'INVOICEABLE' },
      });
    }
    await signInAndSettle(page, s.adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/placements');
    await page.getByTestId('placements-select-all').check();
    // Waived by somebody else after this page was read.
    await prisma.placement.update({ where: { relationId: other.id }, data: { invoiceState: 'WAIVED' } });
    await page.getByTestId('placements-bulk-invoice').click();
    await page.getByTestId('confirm-dialog-input').fill('INV-BULK-1');
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByText('Updated: 1. Skipped, because they changed meanwhile: 1.')).toBeVisible();
    await expect(page.getByTestId(`placement-row-${s.relation.id}`)).toContainText('INV-BULK-1');
    expect(await placementOf(other.id)).toMatchObject({ invoiceState: 'WAIVED', invoiceRef: null });
    const billed = (await placementOf(s.relation.id))!;
    expect(await prisma.auditLog.count({ where: { orgId: s.org.id, targetId: billed.id, action: 'PLACEMENT_INVOICE_STATE' } })).toBe(1);
  } finally {
    await prisma.placement.deleteMany({ where: { relationId: other.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: other.id } });
    await s.cleanup();
  }
});
