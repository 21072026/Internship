import { randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { registerReminderJobs } from '@/jobs/reminders';
import { jobRegistry, type JobContext } from '@/lib/jobs/registry';
import type { JobName } from '@/lib/jobs/types';
import { startOfUtcDay } from '@/lib/calendarDay';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// The daily jobs `offers.expire`, `reminders.offerDeadline`, `documents.expire`
// and `reminders.reEngagement` work for internship organizations only. The same
// overdue offer, document and "write to me again" date in a marketing
// organization stays exactly as it is and nobody there is written to: in that
// product a person decides which lead gets a mail. The registered handlers are
// called, as the queue calls them, with outbound approval at its default (off),
// so nothing but the sweeps themselves protects the lead.

const STAMP = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const JOBS: JobName[] = ['offers.expire', 'reminders.offerDeadline', 'documents.expire', 'reminders.reEngagement'];
const YESTERDAY = new Date(Date.now() - 2 * 86_400_000);

interface Side { orgId: string; people: { id: string; email: string }[]; personId: string; offerId: string; documentId: string; legacyOfferId: string; lastDayOfferId: string }

async function seedSide(vertical: 'INTERNSHIP' | 'MARKETING'): Promise<Side> {
  const tag = `${vertical.toLowerCase()}-${STAMP}`;
  const { id: orgId } = await prisma.organization.create({ data: { name: `Sweep ${tag}`, slug: `sweep-${tag}`, vertical } });
  const emails = ['admin', 'owner', 'person'].map((who) => uniqueEmail(`sweep-${who}-${tag}`));
  const admin = await seedUser(emails[0], 'SweepWorld123!', 'ADMIN', `Sweep Admin ${tag}`, orgId);
  const owner = await seedUser(emails[1], 'SweepWorld123!', 'MENTOR', `Sweep Owner ${tag}`, orgId);
  const person = await seedUser(emails[2], 'SweepWorld123!', 'MENTEE', `Sweep Person ${tag}`, orgId);
  const relation = await prisma.mentorshipRelation.create({ data: { orgId, mentorId: owner.id, menteeId: person.id } });
  const offer = (org: string | null, expiresAt = YESTERDAY) =>
    prisma.offer.create({ data: { orgId: org, relationId: relation.id, status: 'SENT', position: `Role ${tag}`, sentAt: YESTERDAY, expiresAt, createdById: admin.id } });
  const document = await prisma.document.create({
    data: { ownerId: person.id, uploaderId: person.id, title: `Paper ${tag}`, filename: 'p.pdf', contentType: 'application/pdf', size: 1, data: Buffer.from('x'), reviewStatus: 'APPROVED', validUntil: YESTERDAY },
  });
  await prisma.user.update({ where: { id: person.id }, data: { reEngageAt: YESTERDAY } });
  await prisma.userConsent.create({ data: { userId: person.id, type: 'RE_ENGAGEMENT_POOL', grantedAt: new Date() } });
  return {
    orgId,
    people: [admin, owner, person].map((u, i) => ({ id: u.id, email: emails[i] })),
    personId: person.id,
    offerId: (await offer(orgId)).id,
    // An offer from before the organization column: whose it is, the person says.
    legacyOfferId: (await offer(null)).id,
    // Still open today: the candidate is reminded, once.
    lastDayOfferId: (await offer(orgId, startOfUtcDay(new Date()))).id,
    documentId: document.id,
  };
}

const stateOf = async (s: Side) => ({
  offer: (await prisma.offer.findUniqueOrThrow({ where: { id: s.offerId } })).status,
  legacyOffer: (await prisma.offer.findUniqueOrThrow({ where: { id: s.legacyOfferId } })).status,
  document: (await prisma.document.findUniqueOrThrow({ where: { id: s.documentId } })).reviewStatus,
  told: (await prisma.user.findUniqueOrThrow({ where: { id: s.personId } })).reEngageNotifiedAt !== null,
});

const sides: Side[] = [];

test.afterAll(async () => {
  for (const s of sides) {
    await prisma.offer.deleteMany({ where: { id: { in: [s.offerId, s.legacyOfferId, s.lastDayOfferId] } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ orgId: s.orgId }, { targetId: { in: [s.offerId, s.legacyOfferId] } }] } });
    await prisma.emailLog.deleteMany({ where: { to: { in: s.people.map((p) => p.email) } } });
    await prisma.outboundDraft.deleteMany({ where: { orgId: s.orgId } });
    for (const p of s.people) await cleanupByEmail(p.email);
    await prisma.organization.deleteMany({ where: { id: s.orgId } });
  }
  await prisma.$disconnect();
});

test('the daily expiry and re-contact jobs close and write in an internship organization, and leave a marketing one alone', async () => {
  test.skip(!!process.env.BASE_URL, 'runs the job handlers against the local database');
  const internship = await seedSide('INTERNSHIP');
  sides.push(internship);
  const marketing = await seedSide('MARKETING');
  sides.push(marketing);

  registerReminderJobs();
  // The reminder runs twice: a second run repeats nothing.
  for (const name of [...JOBS, 'reminders.offerDeadline' as const]) {
    const handler = jobRegistry.get(name);
    expect(handler, `${name} has a handler`).toBeTruthy();
    await handler!.run({}, {} as JobContext);
  }

  expect(await stateOf(internship)).toEqual({ offer: 'EXPIRED', legacyOffer: 'EXPIRED', document: 'EXPIRED', told: true });
  expect(await stateOf(marketing)).toEqual({ offer: 'SENT', legacyOffer: 'SENT', document: 'APPROVED', told: false });

  const bells = (userId: string, type: string) => prisma.notification.count({ where: { userId, type } });
  const person = internship.personId;
  expect(await bells(person, 'offer_sent.reminder')).toBe(1);
  expect(await bells(person, 'offer_expired.mentee')).toBe(2);
  expect(await bells(internship.people[1].id, 'offer_expired.mentor')).toBe(2);

  const reached = async (s: Side) => ({
    bells: await prisma.notification.count({ where: { userId: { in: s.people.map((p) => p.id) } } }),
    mails: await prisma.emailLog.count({ where: { to: { in: s.people.map((p) => p.email) } } }),
    drafts: await prisma.outboundDraft.count({ where: { orgId: s.orgId } }),
    deliveries: await prisma.notificationDelivery.count({ where: { userId: { in: s.people.map((p) => p.id) } } }),
  });
  expect(await reached(marketing)).toEqual({ bells: 0, mails: 0, drafts: 0, deliveries: 0 });
  const internshipReached = await reached(internship);
  expect(internshipReached.bells).toBeGreaterThan(0);
  expect(internshipReached.mails).toBeGreaterThan(0);
});
