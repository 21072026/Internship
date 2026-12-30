import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';
import { billableRelationWhere } from '../src/lib/relationLifecycle';

// A loss closes the sales record (#2847): it leaves the meter and "open", stays
// on the board, reopens when moved back, and a win-back turns it into a churn.

const PW = 'LostCloses123!';
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('losing a deal closes the record, moving it back reopens it, winning it back ends it as churned', async ({ page }) => {
  test.setTimeout(150_000);
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Acme Sales Loss ${stamp}`, slug: `loss-${stamp}`, vertical: 'MARKETING' } });
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  const emails = ['rep', 'lead', 'other'].map((k) => uniqueEmail(`loss-${k}`));
  const rep = await seedUser(emails[0], PW, 'MENTOR', 'Loss Rep', org.id);
  const lead = await seedUser(emails[1], PW, 'MENTEE', `Loss Lead ${stamp}`, org.id);
  const other = await seedUser(emails[2], PW, 'MENTOR', 'Other Rep', org.id);
  const record = await prisma.mentorshipRelation.create({
    data: { orgId: org.id, mentorId: rep.id, menteeId: lead.id, pipelineStatus: 'LEAD_QUALIFIED' },
  });
  const state = () =>
    prisma.mentorshipRelation.findUniqueOrThrow({
      where: { id: record.id },
      select: { status: true, lifecycleState: true, pipelineStatus: true, completedAt: true },
    });
  const billable = () => prisma.mentorshipRelation.count({ where: { id: record.id, ...billableRelationWhere() } });
  const move = (pipelineStatus: string, extra = {}) =>
    page.request.put(`/api/mentorship/${record.id}`, { data: { pipelineStatus, ...extra } });

  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, emails[0], PW, '/sales');

    expect((await move('DEAL_LOST', { reasonCode: 'OTHER', reasonNote: 'went quiet' })).status()).toBe(200);
    expect(await state()).toMatchObject({ status: 'COMPLETED', lifecycleState: 'ENDED_EARLY', pipelineStatus: 'DEAL_LOST', completedAt: expect.any(Date) });
    expect(await billable()).toBe(0);

    // Closed, but still on its owner's board.
    await gotoSettled(page, '/sales/board');
    await expect(page.getByTestId('board-card').filter({ hasText: `Loss Lead ${stamp}` }).filter({ visible: true })).toBeVisible();

    // The lead is free meanwhile: with another open record this one stays closed.
    const taken = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, mentorId: other.id, menteeId: lead.id, pipelineStatus: 'LEAD_NEW' },
    });
    const refused = await move('LEAD_QUALIFIED');
    expect(refused.status()).toBe(409);
    expect((await refused.json()).code).toBe('already_mentored');
    expect(await state()).toMatchObject({ status: 'COMPLETED', pipelineStatus: 'DEAL_LOST' });
    await prisma.mentorshipRelation.delete({ where: { id: taken.id } });

    // Lost by mistake: moving it back reopens it.
    expect((await move('LEAD_QUALIFIED')).status()).toBe(200);
    expect(await state()).toEqual({ status: 'ACTIVE', lifecycleState: 'ACTIVE', pipelineStatus: 'LEAD_QUALIFIED', completedAt: null });
    expect(await billable()).toBe(1);
    const events = await prisma.relationLifecycleEvent.findMany({ where: { relationId: record.id }, orderBy: { createdAt: 'asc' } });
    expect(events.map((e) => [e.fromState, e.toState, e.changedById])).toEqual([
      ['ACTIVE', 'ENDED_EARLY', rep.id],
      ['ENDED_EARLY', 'ACTIVE', rep.id],
    ]);

    // Lost for real, then the customer returns: a new journey, the old one churned.
    expect((await move('DEAL_LOST', { reasonCode: 'OTHER', reasonNote: 'cancelled' })).status()).toBe(200);
    await gotoSettled(page, `/sales/leads/${record.id}`);
    await page.getByTestId('win-back-won').click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/sales/leads/') && !u.pathname.endsWith(record.id), { timeout: 30_000 });
    expect(await state()).toMatchObject({ status: 'COMPLETED', lifecycleState: 'ENDED_CHURNED', pipelineStatus: 'DEAL_LOST' });
    expect(await prisma.mentorshipRelation.findFirstOrThrow({ where: { previousRelationId: record.id } })).toMatchObject({ status: 'ACTIVE', pipelineStatus: 'DEAL_WON', mentorId: rep.id });
    // A second return of the same loss is refused.
    expect((await page.request.post(`/api/mentorship/${record.id}/win-back`, { data: { toStage: 'DEAL_WON' } })).status()).toBe(409);
  } finally {
    await prisma.mentorshipRelation.updateMany({ where: { orgId: org.id }, data: { previousRelationId: null } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.activityLog.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const e of emails) await cleanupByEmail(e);
    await prisma.pipelineStage.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
