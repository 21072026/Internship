import { test, expect, type APIResponse } from '@playwright/test';
import type { Prisma } from '@prisma/client';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// A row that changes between a route's read and its write. The test holds the row
// lock with the change uncommitted: the request reads the old state, waits at its
// write, and meets the new one. What was decided first has to stand.

const PW = 'Meanwhile123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function requestDuring(change: (tx: Prisma.TransactionClient) => Promise<unknown>, send: () => Promise<APIResponse>): Promise<APIResponse> {
  const { pending } = await prisma.$transaction(
    async (tx) => {
      await change(tx);
      const pending = send();
      // Long enough for the route to have read and to be waiting for the lock.
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      return { pending };
    },
    { timeout: 20_000 },
  );
  return pending;
}

test('what somebody else decided a moment earlier stands', async ({ page }) => {
  const adminEmail = uniqueEmail('dm-admin');
  const mentorEmail = uniqueEmail('dm-mentor');
  const menteeEmail = uniqueEmail('dm-mentee');
  const org = await prisma.organization.create({ data: { name: 'Meanwhile Org', slug: `meanwhile-${Date.now()}` } });
  const admin = await seedUser(adminEmail, PW, 'ADMIN', 'DM Admin', org.id);
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'DM Mentor', org.id);
  const mentee = await seedUser(menteeEmail, PW, 'MENTEE', 'DM Mentee', org.id);
  const rel = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id } });
  const offer = await prisma.offer.create({ data: { orgId: org.id, relationId: rel.id, position: 'As sent', createdById: admin.id } });
  const ask = await prisma.meetingRequest.create({
    data: { relationId: rel.id, requestedById: mentee.id, topic: 'Declined meanwhile', proposedAt: new Date(Date.now() + 3 * 86_400_000) },
  });
  const issue = await prisma.newsletter.create({
    data: { orgId: org.id, subject: 'On its way', content: {}, status: 'SCHEDULED', scheduledAt: new Date(Date.now() + 86_400_000), createdById: admin.id },
  });

  try {
    await signInAndSettle(page, adminEmail, PW, '/admin');

    // An edit that changes nothing is not a conflict.
    expect((await page.request.patch(`/api/offers/${offer.id}`, { data: {} })).status()).toBe(200);

    // An offer sent from another tab keeps the terms it was sent with.
    const edit = await requestDuring(
      (tx) => tx.offer.update({ where: { id: offer.id }, data: { status: 'SENT' } }),
      () => page.request.patch(`/api/offers/${offer.id}`, { data: { position: 'Changed after sending' } }),
    );
    expect(edit.status()).toBe(409);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: offer.id } })).position).toBe('As sent');

    // A declined request books nothing.
    const accept = await requestDuring(
      (tx) => tx.meetingRequest.update({ where: { id: ask.id }, data: { status: 'DECLINED' } }),
      () => page.request.patch(`/api/meeting-requests/${ask.id}`, { data: { action: 'accept' } }),
    );
    expect(accept.status()).toBe(409);
    expect((await accept.json()).code).toBe('already_handled');
    expect((await prisma.meetingRequest.findUniqueOrThrow({ where: { id: ask.id } })).status).toBe('DECLINED');
    expect(await prisma.meeting.count({ where: { relationId: rel.id } })).toBe(0);

    // An issue that started going out cannot be canceled into a deletable one.
    const cancel = await requestDuring(
      (tx) => tx.newsletter.update({ where: { id: issue.id }, data: { status: 'SENDING' } }),
      () => page.request.patch(`/api/admin/newsletters/${issue.id}`, { data: { action: 'cancel' } }),
    );
    expect(cancel.status()).toBe(409);
    expect((await prisma.newsletter.findUniqueOrThrow({ where: { id: issue.id } })).status).toBe('SENDING');

    // "One stage further" for several people takes nobody back from where a colleague put them.
    const advance = await requestDuring(
      (tx) => tx.mentorshipRelation.update({ where: { id: rel.id }, data: { pipelineStatus: 'INTERVIEW_PENDING_250' } }),
      () => page.request.post('/api/admin/candidates/bulk', { data: { candidateIds: [mentee.id], action: 'advanceStage' } }),
    );
    expect(await advance.json()).toMatchObject({ advanced: 0, skipped: 1, reasons: { changed_meanwhile: 1 }, partial: false });
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: rel.id } })).pipelineStatus).toBe('INTERVIEW_PENDING_250');
  } finally {
    await prisma.newsletter.deleteMany({ where: { orgId: org.id } });
    await prisma.offer.deleteMany({ where: { relationId: rel.id } });
    await prisma.meeting.deleteMany({ where: { relationId: rel.id } });
    await prisma.meetingRequest.deleteMany({ where: { relationId: rel.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    for (const email of [adminEmail, mentorEmail, menteeEmail]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
