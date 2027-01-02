#!/usr/bin/env node
/**
 * sanitize-db — turn a copy of production into preview data (#1186).
 *
 * The shared preview environment has been running on real data. Realistic data
 * is genuinely valuable for testing; real *people's* data is unnecessary risk.
 * This script keeps the shape and throws away the person: relationships,
 * pipeline history, dates and counts survive untouched — names, addresses,
 * notes, message bodies, files and every secret do not.
 *
 * Usage:
 *   DATABASE_URL=mysql://…/internship_crm_preview node scripts/sanitize-db.mjs
 *   … --verify-only    check that a preview database is still clean, change nothing
 *
 * SAFETY — the mirror image of seed-demo's guard. That one refuses to write
 * demo rows anywhere but a local/demo database; this one refuses to run
 * anywhere but a preview database. There is deliberately NO force flag: the
 * whole point is that it cannot be pointed at production, and an escape hatch
 * is exactly how that happens at 2am. It also checks the database NAME parsed
 * out of the URL rather than searching the whole string, so a host that merely
 * happens to contain "preview" cannot unlock a production database name.
 *
 * ── PII inventory ────────────────────────────────────────────────────────────
 * Every model in prisma/schema.prisma was reviewed; a model missed here is a
 * leak, so the ones deliberately left ALONE are listed too.
 *
 * Rewritten (identity replaced, row kept):
 *   User (email, fullName, displayName, phone, whatsapp, birthDate, city,
 *         country, bio, interests, targetPosition, university, department,
 *         referralSource, linkedin/github/portfolio URLs, cvUrl, avatarUrl,
 *         password, twoFactorSecret, icsFeedToken, referralCode)
 *   Company (contactEmail, address, description)
 *   Source (contactName, contactEmail)
 *   CompanyInquiry (contactName, email, phone, message)
 *   MentorApplication (fullName, email, phone, experience, motivation, linkedinUrl,
 *                      rejectReason, adminNote, interviewNotes, referenceName,
 *                      referenceContact, referenceOutcome)
 *   EmailLog (to, subject, error)
 *   MeetingGuest (email, name, rsvpToken) — an external invitee's address, and
 *                 the address is the ONLY identifier they have here: no account,
 *                 no consent record, and no self-service erasure path. Rewritten
 *                 per row (the email column is uniquely indexed per meeting) and
 *                 the token re-minted, so no preview link opens a real meeting.
 *   ActivityLog (actorEmail, detail, ip, userAgent)
 *   AuditLog (detail)
 *   Notification (text, params)
 *
 * Emptied (free text written by or about a person):
 *   Message.body, MessageAttachment (rows), SafeguardingFlag (rows),
 *   SupportMessage.body,
 *   SupportAttachment (rows), SupportTicket.subject, RelationNote.body, Kudo.reason,
 *   PersonalNote.body, Evaluation.comment + publicExcerpt, InteractionLog.notes
 *   + subject, MentorQuestion.question/answer, MeetingRequest.topic,
 *   WeeklyReport.summary/blockers/mentorComment, Goal.description,
 *   ProjectJoinRequest.message,
 *   MentorshipRequest.message, CompanyInterest.note, InterviewRequest.note,
 *   Offer.compensationNote/declineNote, Meeting.title/meetLink,
 *   MenteeOnboarding.steps, Announcement (text/translations/link),
 *   StatusChange.reasonNote, RosterRun.absentKeys (the keys — addresses — a
 *   roster feed did not mention), MentorshipRequest.rematchNote,
 *   InterviewRequest.declineNote/cancelReason, SurveyAnswer.text,
 *   MeetingFeedback.note, Application.coverNote/dispositionNote,
 *   ApplicationEvent.note, CandidateOutreach.firstMessage,
 *   MatchFeedback.reasonNote, Placement.note, SessionAgendaItem.text (#2098)
 *
 *   Everything below "Added in #4577" in run() — the tables that arrived after
 *   this header was written. The list is no longer kept here by hand:
 *   scripts/test/sanitize-coverage.test.mjs compares this script with the
 *   decisions in scripts/check-erasure-coverage.mjs and fails on a column about
 *   a person, or a credential, that it neither deletes nor overwrites.
 *
 * Neutralised (a live link to a customer's system):
 *   RosterFeed — secretEnc dropped and every feed switched off, so a preview
 *   never fetches from a customer's HR server with a copied credential.
 *
 *   The per-person half of this list is ALSO what account erasure must reach:
 *   src/lib/accountErasure.ts scrubs every one of them for a single person, and
 *   its COVERAGE block names the few it deliberately leaves, with the reason
 *   (#2106). A new free-text column about a person goes in both places; the
 *   erasure half is enforced by `npm run check:erasure-coverage` (#2098).
 *
 * Deleted outright (files and credentials — nothing to anonymise):
 *   CvFile, AvatarFile, Document, AnnouncementImage, MessageAttachment,
 *   SupportAttachment, InvitationToken, PasswordResetToken,
 *   EmailVerificationToken, ImpersonationGrant, SsoLoginGrant, ApiKey,
 *   Webhook, MeetingRoomState, PageView, RosterRowResult (the roster-feed run
 *   log: one row per person per run, keyed by their address),
 *   GoogleCalendarConnection, SignInDevice, Subscriber
 *
 * Left alone on purpose (structure, not people — this is the test value):
 *   Organization (except SSO and contact addresses), PipelineStage, StageSla, UserConsent, MentorshipRelation,
 *   StatusChange (except reasonNote), Evaluation scores, InterviewPanel(+Member),
 *   EvaluationTemplate/Criterion, Goal.status/dates, Project, ProjectMember,
 *   ProjectTaskTemplate, Cohort, CompanyNeed, CompanyNeedAlert, Requisition,
 *   Meeting timing/RSVP, MeetingSeries(+Reminder, +OccurrenceEnd),
 *   AvailabilitySlot (+Exception), Conversation(+Participant), MessageReaction,
 *   MessageHiddenFor, Setting, CompanyEntitlement, AiUsage, DocumentRequirement
 *   (+Reminder), WeeklyReportReminder, Offer status/dates.
 */

import { Prisma, PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();

const DEMO_DOMAIN = 'demo.example.com';
// One known password for every account, so anyone testing preview can sign in
// as anybody. Preview is not a place where a password protects anything — the
// data is synthetic by the time this finishes.
const PREVIEW_PASSWORD = process.env.SANITIZE_PASSWORD || 'PreviewPass123!';
const PLACEHOLDER = '[redacted for preview]';

const FIRST = ['Ada', 'Baran', 'Ceyda', 'Deniz', 'Ege', 'Feray', 'Gökhan', 'Hale', 'Ilgaz', 'Jale',
  'Kerem', 'Lale', 'Mert', 'Nehir', 'Oya', 'Pınar', 'Rüya', 'Sinan', 'Tuna', 'Ulaş', 'Vera', 'Yaren', 'Zeki'];
const LAST = ['Akın', 'Bilge', 'Coşkun', 'Duran', 'Erdem', 'Fidan', 'Güneş', 'Halıcı', 'Işık',
  'Kaya', 'Limon', 'Mutlu', 'Narin', 'Özkan', 'Polat', 'Sarı', 'Tekin', 'Uçar', 'Yıldız'];

const fakeName = (i) => `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;

/** The database name, not the whole URL — see the safety note above. */
function databaseName(url) {
  try {
    // mysql:// URLs parse fine with the WHATWG parser; the pathname is /<name>.
    return new URL(url).pathname.replace(/^\//, '').split('?')[0];
  } catch {
    return '';
  }
}

function assertPreviewTarget() {
  const url = process.env.DATABASE_URL || '';
  const name = databaseName(url);
  const ok = /preview/i.test(name) || /internship_pr/i.test(name);
  if (!ok) {
    console.error(
      `sanitize-db: refusing to run.\n` +
        `  database name: ${name || '(unparseable)'}\n` +
        `  This script only runs against a preview database (a name containing ` +
        `"preview" or "internship_pr"). There is no force flag on purpose — it must not ` +
        `be possible to point this at production.`
    );
    process.exit(1);
  }
  return name;
}

async function sanitizeUsers() {
  const users = await prisma.user.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } });
  const hashed = await bcrypt.hash(PREVIEW_PASSWORD, 10);
  let i = 0;
  for (const u of users) {
    const n = i++;
    await prisma.user.update({
      where: { id: u.id },
      data: {
        email: `user${n + 1}@${DEMO_DOMAIN}`,
        fullName: fakeName(n),
        displayName: null,
        password: hashed,
        phone: null,
        whatsapp: null,
        birthDate: null,
        city: null,
        country: null,
        bio: null,
        interests: null,
        targetPosition: null,
        university: null,
        department: null,
        referralSource: null,
        linkedinUrl: null,
        githubUrl: null,
        portfolioUrl: null,
        cvUrl: null,
        avatarUrl: null,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        // Personal share links are credentials of a sort — a leaked calendar
        // feed URL keeps working forever.
        icsFeedToken: null,
        referralCode: null,
        personalMeetingUrl: null,
        externalId: null,
        // What an admin wrote about them.
        reEngageNote: null,
        benchedReason: null,
        ssoSyncError: null,
      },
    });
  }
  return users.length;
}

async function run() {
  const name = assertPreviewTarget();
  const verifyOnly = process.argv.includes('--verify-only');
  console.log(`sanitize-db: target ${name}${verifyOnly ? ' (verify only)' : ''}`);

  // Answering "is preview still clean?" without touching anything is worth
  // having on its own — a restore, a stray import or a half-finished run all
  // leave the same symptom, and this is how a pipeline notices.
  if (verifyOnly) {
    await verify();
    return;
  }

  // 1 · Files and credentials — nothing to anonymise, so they go.
  const deletions = [
    ['cvFile', () => prisma.cvFile.deleteMany({})],
    ['avatarFile', () => prisma.avatarFile.deleteMany({})],
    ['companyLogo', () => prisma.companyLogo.deleteMany({})],
    ['document', () => prisma.document.deleteMany({})],
    ['announcementImage', () => prisma.announcementImage.deleteMany({})],
    ['messageAttachment', () => prisma.messageAttachment.deleteMany({})],
    // Safeguarding flags (#2056) point at message text that is emptied below,
    // and a review record means nothing without it.
    ['safeguardingFlag', () => prisma.safeguardingFlag.deleteMany({})],
    ['supportAttachment', () => prisma.supportAttachment.deleteMany({})],
    ['invitationToken', () => prisma.invitationToken.deleteMany({})],
    ['passwordResetToken', () => prisma.passwordResetToken.deleteMany({})],
    ['emailVerificationToken', () => prisma.emailVerificationToken.deleteMany({})],
    ['impersonationGrant', () => prisma.impersonationGrant.deleteMany({})],
    ['ssoLoginGrant', () => prisma.ssoLoginGrant.deleteMany({})],
    ['sessionRefreshGrant', () => prisma.sessionRefreshGrant.deleteMany({})],
    // Remembered devices are live credentials belonging to real people (#1495).
    ['trustedDevice', () => prisma.trustedDevice.deleteMany({})],
    ['apiKey', () => prisma.apiKey.deleteMany({})],
    ['webhook', () => prisma.webhook.deleteMany({})],
    ['meetingRoomState', () => prisma.meetingRoomState.deleteMany({})],
    ['pageView', () => prisma.pageView.deleteMany({})],
    ['rosterRowResult', () => prisma.rosterRowResult.deleteMany({})],
    // A real person's Google Calendar grant, and the browsers they sign in from (#2098).
    ['googleCalendarConnection', () => prisma.googleCalendarConnection.deleteMany({})],
    // Its provider-neutral successor (#1989): the same grants, sealed the same way.
    ['calendarConnection', () => prisma.calendarConnection.deleteMany({})],
    ['signInDevice', () => prisma.signInDevice.deleteMany({})],
    ['subscriber', () => prisma.subscriber.deleteMany({})], // consent credentials and external contact PII (#1406)
    // ── Added in #4577, measured against scripts/check-erasure-coverage.mjs ──
    // Text a model wrote about a person, and what a person reported or answered.
    ['aiArtifact', () => prisma.aiArtifact.deleteMany({})],
    ['profileDigest', () => prisma.profileDigest.deleteMany({})],
    ['requisitionFit', () => prisma.requisitionFit.deleteMany({})],
    ['supportReport', () => prisma.supportReport.deleteMany({})], // the screenshot files cascade
    ['formResponse', () => prisma.formResponse.deleteMany({})],
    ['companyAttributeValue', () => prisma.companyAttributeValue.deleteMany({})],
    ['userAttributeValue', () => prisma.userAttributeValue.deleteMany({})],
    ['practiceSession', () => prisma.practiceSession.deleteMany({})],
    ['affiliateApplication', () => prisma.affiliateApplication.deleteMany({})],
    ['savedView', () => prisma.savedView.deleteMany({})],
    // Address lists and delivery logs.
    ['newsletterSend', () => prisma.newsletterSend.deleteMany({})],
    ['reportSubscription', () => prisma.reportSubscription.deleteMany({})],
    ['accountLockout', () => prisma.accountLockout.deleteMany({})],
    ['emailSuppression', () => prisma.emailSuppression.deleteMany({})],
    ['emailDeliveryEvent', () => prisma.emailDeliveryEvent.deleteMany({})],
    ['contactPermission', () => prisma.contactPermission.deleteMany({})],
    // Work that would still be DONE for a real person: queued mail, held mail,
    // and the event log that feeds webhooks.
    ['outboundDraft', () => prisma.outboundDraft.deleteMany({})],
    ['job', () => prisma.job.deleteMany({})],
    ['domainEvent', () => prisma.domainEvent.deleteMany({})],
    ['apiImport', () => prisma.apiImport.deleteMany({})],
    ['apiIdempotencyKey', () => prisma.apiIdempotencyKey.deleteMany({})],
    // Ways in, and real people's phones.
    ['userIdentity', () => prisma.userIdentity.deleteMany({})],
    ['loginLinkToken', () => prisma.loginLinkToken.deleteMany({})],
    ['twoFactorRecoveryCode', () => prisma.twoFactorRecoveryCode.deleteMany({})],
    ['chatLoginGrant', () => prisma.chatLoginGrant.deleteMany({})],
    ['pushSubscription', () => prisma.pushSubscription.deleteMany({})],
    ['nativePushToken', () => prisma.nativePushToken.deleteMany({})],
    // A customer's other systems: the copied key would sync, post or stream
    // from preview. Children first, for what does not cascade.
    ['externalEvent', () => prisma.externalEvent.deleteMany({})],
    ['externalProfileLink', () => prisma.externalProfileLink.deleteMany({})],
    ['externalSyncState', () => prisma.externalSyncState.deleteMany({})],
    ['externalConnection', () => prisma.externalConnection.deleteMany({})],
    ['chatIdentity', () => prisma.chatIdentity.deleteMany({})],
    ['chatWorkspace', () => prisma.chatWorkspace.deleteMany({})],
    ['auditDrain', () => prisma.auditDrain.deleteMany({})],
  ];
  for (const [label, fn] of deletions) {
    const { count } = await fn();
    if (count) console.log(`  deleted ${count} ${label}`);
  }

  // 2 · People.
  const userCount = await sanitizeUsers();
  console.log(`  rewrote ${userCount} users`);

  // 3 · Free text written by or about a person. The ROWS stay — counts, dates
  //     and relationships are the test value — only the words go.
  const blanks = [
    ['message', () => prisma.message.updateMany({ data: { body: PLACEHOLDER, inboundMessageId: null } })],
    ['supportMessage', () => prisma.supportMessage.updateMany({ data: { body: PLACEHOLDER } })],
    ['supportTicket', () => prisma.supportTicket.updateMany({ data: { subject: PLACEHOLDER } })],
    ['relationNote', () => prisma.relationNote.updateMany({ data: { body: PLACEHOLDER } })],
    ['kudo', () => prisma.kudo.updateMany({ data: { reason: PLACEHOLDER } })],
    ['personNote', () => prisma.personNote.updateMany({ data: { body: PLACEHOLDER } })],
    ['personalNote', () => prisma.personalNote.updateMany({ data: { body: PLACEHOLDER } })],
    ['evaluation', () => prisma.evaluation.updateMany({ data: { comment: null, publicExcerpt: null } })],
    ['accountNote', () => prisma.accountNote.updateMany({ data: { body: PLACEHOLDER } })],
    ['interactionLog', () => prisma.interactionLog.updateMany({ data: { notes: PLACEHOLDER, subject: null } })],
    ['mentorQuestion', () => prisma.mentorQuestion.updateMany({ data: { question: PLACEHOLDER, answer: null } })],
    ['meetingRequest', () => prisma.meetingRequest.updateMany({ data: { topic: PLACEHOLDER } })],
    ['weeklyReport', () => prisma.weeklyReport.updateMany({ data: { summary: PLACEHOLDER, blockers: null, mentorComment: null } })],
    ['goal', () => prisma.goal.updateMany({ data: { title: PLACEHOLDER, description: null, successCriteria: null } })],
    ['projectJoinRequest', () => prisma.projectJoinRequest.updateMany({ data: { message: null, decisionNote: null } })],
    ['mentorshipRequest', () => prisma.mentorshipRequest.updateMany({ data: { message: null, rematchNote: null, cancelReason: null, targetPosition: null, preferredField: null } })],
    ['companyInterest', () => prisma.companyInterest.updateMany({ data: { note: null } })],
    ['interviewRequest', () => prisma.interviewRequest.updateMany({ data: { note: null, declineNote: null, cancelReason: null } })],
    // Free text added after #2106, swept by erasure since #2098.
    ['surveyAnswer', () => prisma.surveyAnswer.updateMany({ data: { text: null } })],
    ['meetingFeedback', () => prisma.meetingFeedback.updateMany({ data: { note: null } })],
    ['application', () => prisma.application.updateMany({ data: { coverNote: null, dispositionNote: null, screeningAnswers: Prisma.DbNull } })],
    ['applicationEvent', () => prisma.applicationEvent.updateMany({ data: { note: null } })],
    ['candidateOutreach', () => prisma.candidateOutreach.updateMany({ data: { firstMessage: null } })],
    ['matchFeedback', () => prisma.matchFeedback.updateMany({ data: { reasonNote: null } })],
    ['placement', () => prisma.placement.updateMany({ data: { note: null } })],
    ['sessionAgendaItem', () => prisma.sessionAgendaItem.updateMany({ data: { text: PLACEHOLDER } })],
    ['offer', () => prisma.offer.updateMany({ data: { compensationNote: null, declineNote: null, equityNote: null, letterSnapshot: null, acceptedIp: null, acceptedUserAgent: null } })],
    ['statusChange', () => prisma.statusChange.updateMany({ data: { reasonNote: null } })],
    ['rosterRun', () => prisma.rosterRun.updateMany({ data: { absentKeys: Prisma.DbNull } })],
    // A copied credential and a live schedule against a customer's HR server.
    ['rosterFeed', () => prisma.rosterFeed.updateMany({ data: { secretEnc: null, enabled: false, url: null, sftpHost: null, sftpUsername: null, sftpPath: null } })],
    ['menteeOnboarding', () => prisma.menteeOnboarding.updateMany({ data: { steps: {} } })],
    // A meeting title often names the person; the link is a live room.
    ['meeting', () => prisma.meeting.updateMany({ data: { title: PLACEHOLDER, meetLink: null, cancelReason: null } })],
    ['announcement', () => prisma.announcement.updateMany({ data: { text: PLACEHOLDER, translations: {}, link: null } })],
    // A notification's text and params are a rendered sentence about somebody.
    ['notification', () => prisma.notification.updateMany({ data: { text: null, params: {} } })],
    ['auditLog', () => prisma.auditLog.updateMany({ data: { detail: null } })],
    ['emailLog', () => prisma.emailLog.updateMany({ data: { to: `user@${DEMO_DOMAIN}`, subject: PLACEHOLDER, error: null } })],
    ['activityLog', () => prisma.activityLog.updateMany({ data: { actorEmail: null, detail: null, ip: null, userAgent: null } })],
    ['companyInquiry', () => prisma.companyInquiry.updateMany({ data: { contactName: PLACEHOLDER, email: `inquiry@${DEMO_DOMAIN}`, phone: null, message: null, note: null } })],
    ['company', () => prisma.company.updateMany({ data: { contactEmail: null, contactName: null, contactPhone: null, contactPosition: null, address: null, description: null } })],
    ['source', () => prisma.source.updateMany({ data: { contactName: null, contactEmail: null } })],
    // ── Added in #4577 ──
    ['sessionNote', () => prisma.sessionNote.updateMany({ data: { body: PLACEHOLDER } })],
    ['sessionNoteRevision', () => prisma.sessionNoteRevision.updateMany({ data: { body: PLACEHOLDER } })],
    ['sessionNoteActionItem', () => prisma.sessionNoteActionItem.updateMany({ data: { text: PLACEHOLDER } })],
    ['projectTask', () => prisma.projectTask.updateMany({ data: { title: PLACEHOLDER } })],
    ['mentorshipRelation', () => prisma.mentorshipRelation.updateMany({ data: { closurePlan: null, nextActionNote: null } })],
    ['followUpEvent', () => prisma.followUpEvent.updateMany({ data: { fromNote: null, toNote: null } })],
    ['relationLifecycleEvent', () => prisma.relationLifecycleEvent.updateMany({ data: { reasonNote: null } })],
    ['mentorOffer', () => prisma.mentorOffer.updateMany({ data: { message: null } })],
    ['matchProposal', () => prisma.matchProposal.updateMany({ data: { note: null } })],
    ['matchDecision', () => prisma.matchDecision.updateMany({ data: { note: null } })],
    ['interviewPanel', () => prisma.interviewPanel.updateMany({ data: { title: null } })],
    ['meetingSeries', () => prisma.meetingSeries.updateMany({ data: { title: PLACEHOLDER, fixedLink: null } })],
    ['meetingAttendance', () => prisma.meetingAttendance.updateMany({ data: { note: null } })],
    ['availabilitySlot', () => prisma.availabilitySlot.updateMany({ data: { note: null } })],
    ['availabilityException', () => prisma.availabilityException.updateMany({ data: { reason: null } })],
    ['documentReview', () => prisma.documentReview.updateMany({ data: { reviewerEmail: null, reviewToken: null, note: null } })],
    ['companyContact', () => prisma.companyContact.updateMany({ data: { name: PLACEHOLDER, email: null, phone: null } })],
    ['postCampaignRecipient', () => prisma.postCampaignRecipient.updateMany({ data: { recipientName: null, addressBlock: PLACEHOLDER } })],
    // A person's own canned replies; the org-wide ones are configuration.
    ['messageTemplate', () => prisma.messageTemplate.updateMany({ where: { ownerId: { not: null } }, data: { title: PLACEHOLDER, translations: Prisma.DbNull, subjects: Prisma.DbNull } })],
    ['affiliatePartner', () => prisma.affiliatePartner.updateMany({ data: { displayName: PLACEHOLDER, contactEmail: null, payoutDetailsCipher: null } })],
    ['affiliateRefund', () => prisma.affiliateRefund.updateMany({ where: { reason: { not: null } }, data: { reason: PLACEHOLDER } })],
    ['affiliateCommission', () => prisma.affiliateCommission.updateMany({ where: { calculationNote: { not: null } }, data: { calculationNote: PLACEHOLDER } })],
    // Sign-in at a customer's identity provider, with their keys. Off, or
    // nobody could use the preview password in that organisation.
    ['organization', () => prisma.organization.updateMany({
      data: {
        ssoEnabled: false, ssoEnforced: false, ssoEntryPoint: null, ssoLogoutUrl: null, ssoCertificate: null,
        ssoSpKey: null, ssoSpCert: null, ssoClientId: null, ssoClientSecretEnc: null, ssoDiscoveryUrl: null,
        supportEmail: null, billingEmail: null,
      },
    })],
  ];
  for (const [label, fn] of blanks) {
    const { count } = await fn();
    if (count) console.log(`  blanked ${count} ${label}`);
  }

  // External meeting guests, one row at a time: @@unique([meetingId, email])
  // means a single updateMany to one address would collide the moment a meeting
  // has two guests. The token is re-minted rather than kept, so a link copied
  // out of preview cannot answer for a real invitation.
  const guests = await prisma.meetingGuest.findMany({ select: { id: true } });
  for (const [n, g] of guests.entries()) {
    await prisma.meetingGuest.update({
      where: { id: g.id },
      data: {
        email: `guest${n + 1}@${DEMO_DOMAIN}`,
        name: null,
        rsvpToken: randomBytes(24).toString('hex'),
      },
    });
  }
  if (guests.length) console.log(`  rewrote ${guests.length} meetingGuest`);

  // Survey invitees: an address and a live answer link, unique per survey and
  // round, so one row at a time like the guests.
  const invitees = await prisma.surveyInvitation.findMany({ select: { id: true } });
  for (const [n, i] of invitees.entries()) {
    await prisma.surveyInvitation.update({
      where: { id: i.id },
      data: { email: `invitee${n + 1}@${DEMO_DOMAIN}`, tokenHash: randomBytes(32).toString('hex') },
    });
  }
  if (invitees.length) console.log(`  rewrote ${invitees.length} surveyInvitation`);

  // MentorApplication carries an applicant's own words plus their contact
  // details, and its email column is indexed, so it is rewritten per row to
  // keep the values distinct.
  const apps = await prisma.mentorApplication.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } });
  let a = 0;
  for (const app of apps) {
    const n = a++;
    await prisma.mentorApplication.update({
      where: { id: app.id },
      data: {
        fullName: fakeName(n),
        email: `applicant${n + 1}@${DEMO_DOMAIN}`,
        phone: null,
        experience: null,
        motivation: null,
        linkedinUrl: null,
        rejectReason: null,
        // Private admin commentary about a real person (#1806) — same class of
        // free text as rejectReason, so it is dropped for the same reason.
        adminNote: null,
        // The screening record (#1807): interview notes about the applicant
        // and a third party's reference details.
        interviewNotes: null,
        referenceName: null,
        referenceContact: null,
        referenceOutcome: null,
        formAnswers: Prisma.DbNull,
      },
    });
  }
  if (apps.length) console.log(`  rewrote ${apps.length} mentorApplication`);

  await verify();
}

/**
 * Prove it worked. A sanitiser that silently half-ran is worse than none: the
 * data would look safe and not be. Anything found here exits non-zero so a
 * pipeline stops instead of publishing the result.
 */
async function verify() {
  const problems = [];

  const subscribers = await prisma.subscriber.count();
  if (subscribers > 0) problems.push(`${subscribers} subscriber addresses/consent credentials remain`);

  const guestEmails = await prisma.meetingGuest.count({
    where: { NOT: { email: { endsWith: `@${DEMO_DOMAIN}` } } },
  });
  if (guestEmails > 0) problems.push(`${guestEmails} meeting guests still have a non-demo email`);

  // Tables that must be empty, and addresses outside the User table (#4577).
  for (const [label, count] of [
    ['copied credentials of other systems', (await prisma.externalConnection.count()) + (await prisma.chatWorkspace.count()) + (await prisma.auditDrain.count())],
    ['queued or held mails', (await prisma.job.count()) + (await prisma.outboundDraft.count())],
    ['AI texts about people', (await prisma.aiArtifact.count()) + (await prisma.profileDigest.count())],
    ['company contacts with a name or number', await prisma.company.count({ where: { OR: [{ contactName: { not: null } }, { contactPhone: { not: null } }, { contactEmail: { not: null } }] } })],
    ['address book entries with an address', await prisma.companyContact.count({ where: { OR: [{ email: { not: null } }, { phone: { not: null } }] } })],
    ['survey invitees with a non-demo email', await prisma.surveyInvitation.count({ where: { NOT: { email: { endsWith: `@${DEMO_DOMAIN}` } } } })],
    ['organisations with single sign-on switched on', await prisma.organization.count({ where: { OR: [{ ssoEnabled: true }, { ssoSpKey: { not: null } }, { ssoClientSecretEnc: { not: null } }] } })],
  ]) {
    if (count > 0) problems.push(`${count} ${label}`);
  }

  const realEmails = await prisma.user.count({ where: { NOT: { email: { endsWith: `@${DEMO_DOMAIN}` } } } });
  if (realEmails > 0) problems.push(`${realEmails} users still have a non-demo email`);

  const withPhone = await prisma.user.count({ where: { OR: [{ phone: { not: null } }, { whatsapp: { not: null } }] } });
  if (withPhone > 0) problems.push(`${withPhone} users still have a phone number`);

  const withFiles =
    (await prisma.cvFile.count()) + (await prisma.avatarFile.count()) + (await prisma.document.count());
  if (withFiles > 0) problems.push(`${withFiles} uploaded files remain`);

  const notes = await prisma.relationNote.count({ where: { NOT: { body: PLACEHOLDER } } });
  if (notes > 0) problems.push(`${notes} relation notes still carry their original text`);

  const comments = await prisma.evaluation.count({ where: { comment: { not: null } } });
  if (comments > 0) problems.push(`${comments} evaluation comments remain`);

  const bodies = await prisma.message.count({ where: { NOT: { body: PLACEHOLDER } } });
  if (bodies > 0) problems.push(`${bodies} message bodies remain`);

  const secrets =
    (await prisma.apiKey.count()) +
    (await prisma.webhook.count()) +
    (await prisma.passwordResetToken.count()) +
    (await prisma.rosterFeed.count({ where: { OR: [{ secretEnc: { not: null } }, { enabled: true }] } }));
  if (secrets > 0) problems.push(`${secrets} credentials remain`);

  if (problems.length > 0) {
    console.error('sanitize-db: VERIFICATION FAILED');
    for (const p of problems) console.error(`  · ${p}`);
    process.exit(1);
  }

  // What survived, so the caller can see the structure is intact.
  const kept = {
    users: await prisma.user.count(),
    relations: await prisma.mentorshipRelation.count(),
    statusChanges: await prisma.statusChange.count(),
    evaluations: await prisma.evaluation.count(),
    meetings: await prisma.meeting.count(),
    messages: await prisma.message.count(),
  };
  console.log('sanitize-db: verification passed. Structure kept:', kept);
}

run()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
