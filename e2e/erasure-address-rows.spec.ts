import { test, expect } from '@playwright/test';
import { Prisma } from '@prisma/client';
import crypto from 'crypto';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { anonymizeUser, forgetCompanyContact, hardDeleteUser } from '../src/lib/accountErasure';
import { ERASED_ADDRESS_BLOCK } from '../src/lib/prospectRetentionRule';

/**
 * The three shapes of personal data an erasure used to walk past (#4572):
 * rows that know the person only by ADDRESS, rows that only a cascade removes
 * (so an anonymised account kept them), and short text columns no `@db.Text`
 * guard looked at. Asked of the database directly, on both erasure modes and on
 * "forget this contact" — with a second tenant holding the same address, whose
 * rows are not ours to touch.
 */

test.afterAll(async () => {
  await prisma.$disconnect();
});

const token = () => crypto.randomBytes(16).toString('hex');
const DAY = 86_400_000;

/** Every address-keyed row there is, for one address in one tenant. */
async function seedAddressRows(orgId: string, email: string, hostId: string, otherId: string, tag: string) {
  const invitation = { orgId, email, label: `Person ${tag}`, role: 'MENTEE' as const, expiresAt: new Date(Date.now() + DAY) };
  const open = await prisma.invitationToken.create({ data: { ...invitation, token: token() } });
  const used = await prisma.invitationToken.create({ data: { ...invitation, token: token(), used: true } });
  const survey = await prisma.survey.create({
    data: { orgId, key: `addr-${token()}`, title: { en: 'Pulse' }, audience: 'MENTEE', anonymity: 'IDENTIFIED' },
  });
  const invitee = (round: string, respondedAt: Date | null) =>
    prisma.surveyInvitation.create({
      data: { orgId, surveyId: survey.id, email, round, tokenHash: token(), respondedAt, expiresAt: new Date(Date.now() + 9 * DAY) },
    });
  const answered = await invitee('1', new Date());
  const waiting = await invitee('2', null);
  const response = await prisma.surveyResponse.create({
    data: {
      orgId, surveyId: survey.id, invitationId: answered.id, respondentRole: 'GUEST',
      answers: { create: [{ questionKey: 'open', value: Prisma.JsonNull, text: `answer ${tag}` }] },
    },
  });
  const conversation = await prisma.conversation.create({
    data: { type: 'GROUP', participants: { create: [{ userId: hostId }] } },
  });
  const meeting = await prisma.meeting.create({
    data: {
      conversationId: conversation.id, title: 'Kick-off', rsvpToken: token(), createdById: hostId,
      guests: { create: [{ email, name: `Person ${tag}`, rsvpToken: token(), invitedById: hostId }] },
    },
  });
  await prisma.reportSubscription.create({
    data: { orgId, reportKey: 'funnel', cadence: 'WEEKLY', hour: 8, locale: 'en', format: 'CSV', recipientEmail: email, recipientName: `Person ${tag}` },
  });
  await prisma.affiliateApplication.create({
    data: { orgId, firstName: 'Person', lastName: tag, email, phone: '+49 30 1', heardFrom: 'SEARCH', consentAt: new Date(), consentTextVersion: '1' },
  });
  const document = await prisma.document.create({
    data: { ownerId: otherId, uploaderId: otherId, title: 'Contract', filename: 'c.pdf', contentType: 'application/pdf', size: 1, data: Buffer.from('x') },
  });
  const review = await prisma.documentReview.create({
    data: { orgId, documentId: document.id, step: 1, reviewerRole: 'EXTERNAL', reviewerEmail: email, reviewToken: token(), decision: 'APPROVED', note: `fine ${tag}` },
  });
  const source = await prisma.source.create({ data: { orgId, name: `Source ${token()}`, contactName: `Person ${tag}`, contactEmail: email } });
  const company = await prisma.company.create({ data: { orgId, name: `Co ${token()}`, contactEmail: email, contactName: `Person ${tag}` } });
  const campaign = async (recipientName: string, sentAt: Date | null = new Date()) =>
    prisma.postCampaign.create({
      data: {
        orgId, name: 'Letter', dataSource: 'x', balancingNote: 'x', letterBody: 'x', code: token(), status: 'SENT',
        recipients: { create: [{ orgId, companyId: company.id, recipientName, addressBlock: `${recipientName}\nStreet 1`, sentAt }] },
      },
      include: { recipients: true },
    });
  const letter = (await campaign(`Person ${tag}`)).recipients[0];
  const unsent = (await campaign(`Person ${tag}`, null)).recipients[0];
  const predecessor = (await campaign('Someone Before')).recipients[0];
  return { orgId, email, open, used, answered, waiting, response, meeting, conversation, document, review, source, company, letter, unsent, predecessor, survey };
}
type Rows = Awaited<ReturnType<typeof seedAddressRows>>;

async function expectForgotten(r: Rows) {
  expect(await prisma.invitationToken.count({ where: { id: r.open.id } })).toBe(0);
  const used = await prisma.invitationToken.findUniqueOrThrow({ where: { id: r.used.id } });
  expect(used.email).toMatch(/^erased-.*@erased\.local$/);
  expect(used.label).toBeNull();
  const answered = await prisma.surveyInvitation.findUniqueOrThrow({ where: { id: r.answered.id } });
  const waiting = await prisma.surveyInvitation.findUniqueOrThrow({ where: { id: r.waiting.id } });
  for (const i of [answered, waiting]) expect(i.email).toMatch(/^erased-.*@erased\.local$/);
  // The answer still counts, the open one is closed so no reminder goes out.
  expect(answered.respondedAt).not.toBeNull();
  expect(waiting.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  const answers = await prisma.surveyAnswer.findMany({ where: { responseId: r.response.id } });
  expect(answers.map((a) => a.text)).toEqual([null]);
  expect(await prisma.meetingGuest.count({ where: { meetingId: r.meeting.id } })).toBe(0);
  expect(await prisma.reportSubscription.count({ where: { orgId: r.orgId, recipientEmail: r.email } })).toBe(0);
  expect(await prisma.affiliateApplication.count({ where: { orgId: r.orgId, email: r.email } })).toBe(0);
  const review = await prisma.documentReview.findUniqueOrThrow({ where: { id: r.review.id } });
  expect([review.reviewerEmail, review.reviewToken, review.note, review.decision]).toEqual([null, null, null, 'APPROVED']);
  const source = await prisma.source.findUniqueOrThrow({ where: { id: r.source.id } });
  expect([source.contactName, source.contactEmail, source.name]).toEqual([null, null, r.source.name]);
  const letter = await prisma.postCampaignRecipient.findUniqueOrThrow({ where: { id: r.letter.id } });
  expect([letter.recipientName, letter.addressBlock]).toEqual([null, ERASED_ADDRESS_BLOCK]);
  // Still in a draft: the letter is not written to them at all.
  expect(await prisma.postCampaignRecipient.count({ where: { id: r.unsent.id } })).toBe(0);
  // A letter to somebody else at the same company is not theirs.
  expect((await prisma.postCampaignRecipient.findUniqueOrThrow({ where: { id: r.predecessor.id } })).recipientName).toBe('Someone Before');
}

async function expectUntouched(r: Rows) {
  expect(await prisma.invitationToken.count({ where: { orgId: r.orgId, email: r.email } })).toBe(2);
  expect(await prisma.surveyInvitation.count({ where: { orgId: r.orgId, email: r.email } })).toBe(2);
  expect(await prisma.surveyAnswer.count({ where: { responseId: r.response.id, text: { not: null } } })).toBe(1);
  expect(await prisma.meetingGuest.count({ where: { meetingId: r.meeting.id, email: r.email } })).toBe(1);
  expect(await prisma.reportSubscription.count({ where: { orgId: r.orgId, recipientEmail: r.email } })).toBe(1);
  expect(await prisma.affiliateApplication.count({ where: { orgId: r.orgId, email: r.email } })).toBe(1);
  expect((await prisma.documentReview.findUniqueOrThrow({ where: { id: r.review.id } })).reviewerEmail).toBe(r.email);
  expect((await prisma.source.findUniqueOrThrow({ where: { id: r.source.id } })).contactEmail).toBe(r.email);
  expect((await prisma.postCampaignRecipient.findUniqueOrThrow({ where: { id: r.letter.id } })).recipientName).toBe(r.letter.recipientName);
}

async function world(withAccount: boolean) {
  const tag = crypto.randomBytes(4).toString('hex');
  const org = (n: string) => prisma.organization.create({ data: { slug: `addr-${n}-${tag}`, name: `Addr ${n} ${tag}` } });
  const [a, b] = [await org('a'), await org('b')];
  const email = uniqueEmail('addr-person').toLowerCase();
  const people: string[] = [];
  const person = async (orgId: string, role: 'MENTOR' | 'MENTEE', mail = uniqueEmail('addr')) => {
    const u = await seedUser(mail, 'AddrErase123!', role, `Addr ${role}`);
    await prisma.user.update({ where: { id: u.id }, data: { orgId } });
    people.push(u.id);
    return u.id;
  };
  const mentorA = await person(a.id, 'MENTOR');
  const mentorB = await person(b.id, 'MENTOR');
  const otherA = await person(a.id, 'MENTEE');
  const otherB = await person(b.id, 'MENTEE');
  const subject = withAccount ? await person(a.id, 'MENTEE', email) : '';
  const own = await seedAddressRows(a.id, email, mentorA, otherA, tag);
  const foreign = await seedAddressRows(b.id, email, mentorB, otherB, tag);
  return {
    tag, email, orgId: a.id, mentor: mentorA, subject, own, foreign,
    cleanup: async () => {
      const orgs = { in: [a.id, b.id] };
      const both = [own, foreign];
      await prisma.meeting.deleteMany({ where: { id: { in: both.map((r) => r.meeting.id) } } });
      await prisma.conversation.deleteMany({ where: { id: { in: both.map((r) => r.conversation.id) } } });
      await prisma.meetingSeries.deleteMany({ where: { createdById: { in: people } } });
      await prisma.postCampaign.deleteMany({ where: { orgId: orgs } });
      await prisma.survey.deleteMany({ where: { orgId: orgs } });
      await prisma.invitationToken.deleteMany({ where: { orgId: orgs } });
      await prisma.interviewPanel.deleteMany({ where: { orgId: orgs } });
      await prisma.source.deleteMany({ where: { orgId: orgs } });
      await prisma.projectTask.deleteMany({ where: { OR: [{ createdById: { in: people } }, { title: '—' }] } });
      await prisma.mentorshipRelation.deleteMany({ where: { OR: [{ menteeId: { in: people } }, { mentorId: { in: people } }] } });
      await prisma.company.deleteMany({ where: { orgId: orgs } });
      await prisma.project.deleteMany({ where: { orgId: orgs } });
      await prisma.accountLockout.deleteMany({ where: { email } });
      await prisma.practiceSession.deleteMany({ where: { orgId: orgs } });
      await prisma.user.deleteMany({ where: { id: { in: people } } });
      await prisma.organization.deleteMany({ where: { id: orgs } });
    },
  };
}

/** Short text about the person, and the rows a hard delete takes by cascade. */
async function seedAccountRows(w: Awaited<ReturnType<typeof world>>) {
  const { tag, subject, mentor, orgId } = w;
  const relation = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: mentor, menteeId: subject, nextActionNote: `call about ${tag}` },
  });
  const goal = await prisma.goal.create({ data: { relationId: relation.id, title: `leave home ${tag}` } });
  const task = (data: Record<string, unknown>) => prisma.projectTask.create({ data: { title: `todo ${tag}`, ...data } });
  await task({ goalId: goal.id, assigneeId: mentor, createdById: mentor });
  await task({ assigneeId: subject, createdById: mentor });
  await task({ createdById: subject });
  const project = await prisma.project.create({ data: { orgId, name: 'Shared', ownerType: 'MENTOR', ownerUserId: mentor } });
  const teamTask = await prisma.projectTask.create({ data: { projectId: project.id, title: 'Ship it', assigneeId: subject } });
  const minutes = await task({ assigneeId: mentor });
  await prisma.sessionNote.create({
    data: { relationId: relation.id, body: 'x', createdById: mentor, actionItems: { create: [{ taskId: minutes.id, text: `todo ${tag}` }] } },
  });
  await prisma.meetingSeries.create({
    data: { relationId: relation.id, title: `Weekly with ${tag}`, daysOfWeek: [1], timeOfDay: '10:00', createdById: mentor },
  });
  await prisma.meetingAttendance.create({
    data: { orgId, relationId: relation.id, meetingAt: new Date(), userId: subject, recordedById: mentor, state: 'NO_SHOW', note: `ill ${tag}` },
  });
  await prisma.interviewPanel.create({ data: { orgId, subjectId: subject, title: `Panel ${tag}`, createdById: mentor } });
  await prisma.pageView.create({ data: { userId: subject, orgId, path: '/portal' } });
  await prisma.practiceSession.create({ data: { orgId, userId: subject, role: 'Dev', turns: [{ a: tag }] } });
  await prisma.pushSubscription.create({ data: { userId: subject, endpoint: `https://push.example/${token()}`, p256dh: 'x', auth: 'x' } });
  await prisma.accountLockout.create({ data: { email: w.email, userId: subject, failedCount: 2, lastIp: '203.0.113.9' } });
  await prisma.user.update({
    where: { id: subject },
    data: {
      icsFeedToken: token(), twoFactorEnabled: true, twoFactorSecret: 'SECRET', personalMeetingUrl: `https://meet.example/${tag}`,
      languages: ['de'], graduationYear: 2020, externalId: `P-${tag}`,
    },
  });
  return { teamTask };
}

async function expectAccountRowsGone(w: Awaited<ReturnType<typeof world>>, teamTaskId: string) {
  const has = { contains: w.tag };
  expect(await prisma.mentorshipRelation.count({ where: { nextActionNote: has } })).toBe(0);
  expect(await prisma.goal.count({ where: { title: has } })).toBe(0);
  expect(await prisma.projectTask.count({ where: { title: has } })).toBe(0);
  expect(await prisma.sessionNoteActionItem.count({ where: { text: has } })).toBe(0);
  expect(await prisma.meetingSeries.count({ where: { OR: [{ title: has }, { createdById: w.mentor, active: true }] } })).toBe(0);
  expect(await prisma.meetingAttendance.count({ where: { note: has } })).toBe(0);
  expect(await prisma.interviewPanel.count({ where: { title: has } })).toBe(0);
  for (const count of [
    prisma.pageView.count({ where: { userId: w.subject } }),
    prisma.practiceSession.count({ where: { userId: w.subject } }),
    prisma.pushSubscription.count({ where: { userId: w.subject } }),
    prisma.accountLockout.count({ where: { OR: [{ userId: w.subject }, { email: w.email }] } }),
  ]) {
    expect(await count).toBe(0);
  }
  // The team's work item stays the team's.
  expect((await prisma.projectTask.findUniqueOrThrow({ where: { id: teamTaskId } })).title).toBe('Ship it');
}

test('anonymising an account reaches its address-keyed rows, cascade-only rows and short notes', async ({ page }) => {
  const w = await world(true);
  try {
    const { teamTask } = await seedAccountRows(w);
    const feed = await prisma.user.findUniqueOrThrow({ where: { id: w.subject }, select: { icsFeedToken: true } });
    const calendar = `/api/calendar/feed/${feed.icsFeedToken}`;
    expect((await page.request.get(calendar)).status()).toBe(200);

    await anonymizeUser(w.subject);

    await expectForgotten(w.own);
    await expectUntouched(w.foreign);
    await expectAccountRowsGone(w, teamTask.id);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: w.subject } });
    expect([user.icsFeedToken, user.twoFactorSecret, user.personalMeetingUrl, user.graduationYear]).toEqual([null, null, null, null]);
    expect(user.languages).toEqual([]);
    expect(user.password).toBe('!erased-no-login');
    // The tombstone the roster feed matches on, so it does not write them back.
    expect(user.externalId).toBe(`P-${w.tag}`);
    expect((await page.request.get(calendar)).status()).toBe(404);
  } finally {
    await w.cleanup();
  }
});

test('a hard delete reaches the same rows', async () => {
  const w = await world(true);
  try {
    const { teamTask } = await seedAccountRows(w);
    await hardDeleteUser(w.subject);
    await expectForgotten(w.own);
    await expectUntouched(w.foreign);
    await expectAccountRowsGone(w, teamTask.id);
  } finally {
    await w.cleanup();
  }
});

test('forgetting a contact without an account reaches them too', async () => {
  const w = await world(false);
  try {
    await forgetCompanyContact(w.email, w.orgId, crypto.randomUUID());
    await expectForgotten(w.own);
    await expectUntouched(w.foreign);
  } finally {
    await w.cleanup();
  }
});
