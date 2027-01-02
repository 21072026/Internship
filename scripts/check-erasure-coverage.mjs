#!/usr/bin/env node
// Guard: every free-text column in the schema has an erasure decision (#2098).
//
// WHY THIS EXISTS
//   Account erasure (src/lib/accountErasure.ts) reaches free text by KEY — the
//   author, the relation whose subject the person is, their address inside
//   their tenant. A column nobody added to that sweep is not an error anywhere:
//   it simply survives an anonymised account, under a row that claims to be
//   anonymous. #2052 and #2106 closed the inventory once; by #2098 ten more
//   `@db.Text` columns about a person (survey answers, cover notes, the mentor
//   application, a rematch reason…) had been added since and were reached by
//   neither path. The rule "a new free-text column about a person belongs in the
//   erasure sweep or in its COVERAGE block" lived only in a comment.
//
//   So every `@db.Text` / `@db.MediumText` / `@db.LongText` column must be listed
//   below as either
//     ERASED  — the sweep reaches it; checked: an erasure module touches the
//               model (`prisma.<model>.`) and either names the column or deletes
//               the rows (`<model>.deleteMany`), or
//     a reason — why erasing it is not erasure's job (configuration, a secret
//               that goes with its owner, a ledger kept by decision…).
//   A column in the schema and not here fails; an entry for a column that no
//   longer exists fails too (a stale decision reads like a live one).
//
//   #4572 found two more shapes of the same gap, both invisible to the rule
//   above because no `@db.Text` column was involved:
//     - SHORT columns: an invitee's address, a meeting guest's name, the title of
//       a goal, the note on an attendance record. Every String/Json column whose
//       NAME says it may hold a person (`PERSON_COLUMN`) needs a decision too
//       (NAMED_DECISIONS).
//     - CASCADES: a table that hangs off `User` with `onDelete: Cascade` goes on a
//       hard delete by itself, and stays whole on an anonymised account, whose
//       row survives. Anonymise must touch it, or KEPT_ON_ANONYMISE says why not.
//
// Run: node scripts/check-erasure-coverage.mjs   (npm run check:erasure-coverage)

import { readFileSync } from 'node:fs';

const SCHEMA_FILE = 'prisma/schema.prisma';
// The modules that make up the erasure sweep. `accountErasure.ts` is the entry
// point; the others are the halves it calls into.
export const ERASURE_FILES = [
  'src/lib/accountErasure.ts',
  'src/lib/addressErasure.ts',
  'src/lib/companyContactErasure.ts',
  'src/lib/externalProfileErasure.ts',
  'src/lib/prospectRetentionRule.ts', // letterSnapshotErasureData()
  'src/lib/outboundDrafts.ts',
  'src/lib/googleCalendarClient.ts',
  'src/lib/microsoftCalendarClient.ts',
];

const ERASED = 'ERASED';

// Reasons shared by many columns.
const CONFIG = 'org/product configuration or copy, written for everyone — not about a person';
const SECRET = 'a credential or cursor of an integration; goes with the connection, not with a person';
const OPS = 'operational error/diagnostic text of the platform, bounded by its own retention or row lifetime';
const BUSINESS = "the organisation's commercial record, not text about a person";

export const DECISIONS = new Map([
  // ── Reached by the sweep ────────────────────────────────────────────────────
  ['User.cvUrl', ERASED],
  ['User.bio', ERASED],
  ['User.interests', ERASED],
  ['User.reEngageNote', ERASED],
  ['Message.body', ERASED],
  ['MessageTemplate.title', ERASED], // the person's OWN templates (ownerId); org-wide ones are CONFIG
  ['Notification.text', ERASED],
  ['SupportMessage.body', ERASED],
  ['SupportReport.description', ERASED],
  ['MentorshipRequest.message', ERASED],
  ['MentorshipRequest.rematchNote', ERASED],
  ['MentorshipRelation.closurePlan', ERASED],
  ['MentorshipRequest.cancelReason', ERASED],
  ['Subscriber.referrer', ERASED], // consent/attribution record deleted by address and tenant (#1406)
  ['CompanyInquiry.message', ERASED],
  ['CompanyInquiry.note', ERASED],
  ['MentorApplication.experience', ERASED],
  ['MentorApplication.motivation', ERASED],
  ['MentorApplication.rejectReason', ERASED],
  ['MentorApplication.adminNote', ERASED],
  ['MentorOffer.message', ERASED],
  ['MentorApplication.interviewNotes', ERASED],
  ['MentorApplication.referenceOutcome', ERASED],
  ['Offer.compensationNote', ERASED],
  ['Offer.declineNote', ERASED],
  // The frozen offer letter names the person and states their pay (#1857).
  ['Offer.letterSnapshot', ERASED],
  ['AiArtifact.content', ERASED],
  ['RequisitionFit.reason', ERASED],
  ['ProfileDigest.digest', ERASED], // #2038 — a summary OF the person, deleted with them
  ['CompanyInterest.note', ERASED],
  ['CandidateOutreach.firstMessage', ERASED],
  ['ProjectJoinRequest.message', ERASED],
  ['ProjectJoinRequest.decisionNote', ERASED],
  ['Evaluation.comment', ERASED],
  ['Evaluation.publicExcerpt', ERASED],
  ['MentorQuestion.question', ERASED],
  ['MentorQuestion.answer', ERASED],
  ['PersonalNote.body', ERASED],
  ['RelationNote.body', ERASED],
  ['PersonNote.body', ERASED],
  ['AccountNote.body', ERASED], // on an account whose contact they are (#4162)
  ['Kudo.reason', ERASED],
  ['SessionNote.body', ERASED],
  ['SessionNoteRevision.body', ERASED],
  ['Goal.description', ERASED],
  ['Goal.successCriteria', ERASED],
  ['SessionAgendaItem.text', ERASED],
  ['InteractionLog.notes', ERASED],
  ['Meeting.cancelReason', ERASED],
  ['StatusChange.reasonNote', ERASED],
  ['RelationLifecycleEvent.reasonNote', ERASED],
  ['TrustedDevice.userAgent', ERASED],
  ['SignInDevice.userAgent', ERASED],
  ['NewsletterSend.error', ERASED],
  ['EmailLog.error', ERASED],
  ['ExternalProfileLink.consent', ERASED],
  ['ExternalProfileLink.attributes', ERASED],
  ['ExternalEvent.properties', ERASED],
  ['OutboundDraft.box', ERASED],
  ['OutboundDraft.summary', ERASED],
  ['WeeklyReport.summary', ERASED],
  ['WeeklyReport.blockers', ERASED],
  ['WeeklyReport.mentorComment', ERASED],
  ['InterviewRequest.note', ERASED],
  ['InterviewRequest.declineNote', ERASED],
  ['InterviewRequest.cancelReason', ERASED],
  ['Application.coverNote', ERASED],
  ['Application.dispositionNote', ERASED],
  ['ApplicationEvent.note', ERASED],
  ['MatchFeedback.reasonNote', ERASED],
  ['Placement.note', ERASED],
  ['MatchProposal.note', ERASED],
  ['MatchDecision.note', ERASED],
  ['RosterRowResult.message', ERASED],
  ['SurveyAnswer.text', ERASED],
  ['MeetingFeedback.note', ERASED],
  ['GoogleCalendarConnection.scope', ERASED],
  ['GoogleCalendarConnection.accessTokenEnc', ERASED],
  ['GoogleCalendarConnection.refreshTokenEnc', ERASED],
  ['GoogleCalendarConnection.lastError', ERASED],
  // Its provider-neutral successor (#1989): disconnect() deletes both rows.
  ['CalendarConnection.scope', ERASED],
  ['CalendarConnection.accessTokenEnc', ERASED],
  ['CalendarConnection.refreshTokenEnc', ERASED],
  ['CalendarConnection.lastError', ERASED],

  // ── Reached another way ─────────────────────────────────────────────────────
  ['DocumentReview.note', ERASED], // written BY them as a reviewer; about them, it cascades with their Document

  // ── Kept, by decision (accountErasure.ts COVERAGE, docs/pii-access-lifecycle.md) ──
  ['AuditLog.detail', 'the audit trail is kept by decision (Art. 17(3)(b)/(e)); bounded by the auditLog retention entry'],
  ['ActivityLog.detail', 'the audit trail is kept by decision (Art. 17(3)(b)/(e)); bounded by activityLogRetentionDays'],
  ['ActivityLog.userAgent', 'the audit trail is kept by decision (Art. 17(3)(b)/(e)); bounded by activityLogRetentionDays'],
  ['SettingChange.oldValue', "an org's configuration history (#1623), not about a person: a key carrying personal data is flagged `redact` in SETTING_SCHEMA and stored as [redacted]; the actor is an id, read live"],
  ['SettingChange.newValue', 'see SettingChange.oldValue'],
  ['EmailSuppression.detail', 'the suppression list must outlive erasure, or an erased bounce/complaint address is mailed again'],
  ['EmailSuppression.releaseReason', "an admin's audited delist reason on the suppression list (see EmailSuppression.detail)"],
  ['EmailDeliveryEvent.detail', 'provider webhook log behind the suppression list; bounded by the emailDeliveryEvent retention entry'],
  ['ContactPermission.reason', 'proof of the contact basis (UWG § 7), kept after erasure for 3 years from the end of the erasure year, then deleted by the contactPermissionProof retention entry (#2098)'],
  ['AffiliatePartner.payoutDetailsCipher', 'payout record of a commercial partner, kept for the bookkeeping duty for 10 years from the end of the year the relationship ended, then cleared by the affiliatePayoutDetails retention entry (#2098)'],
  ['ApiImport.input', 'an API import payload, deleted at its own expiresAt'],
  ['ApiImport.report', 'an API import report, deleted at its own expiresAt'],
  ['ApiIdempotencyKey.responseBody', 'a replay cache for one API response, short-lived by design'],

  // ── Not about a person ──────────────────────────────────────────────────────
  ['Organization.brandLogoUrl', CONFIG],
  ['Organization.brandPalette', CONFIG],
  // The tenant's public welcome page (#1664): the organization's own copy, not a person's.
  ['Organization.welcomeBody', CONFIG],
  ['Organization.ssoEntryPoint', CONFIG],
  ['Organization.ssoCertificate', CONFIG],
  ['Organization.ssoLogoutUrl', CONFIG],
  ['Organization.ssoSpKey', CONFIG],
  ['Organization.ssoSpCert', CONFIG],
  ['Organization.ssoClientSecretEnc', CONFIG],
  ['Organization.ssoDiscoveryUrl', CONFIG],
  ['NotificationTemplate.body', CONFIG],
  ['OfferTemplate.bodyMarkdown', CONFIG],
  ['ContributorTerms.body', CONFIG],
  ['MentoringAgreement.body', CONFIG],
  ['Announcement.text', CONFIG],
  ['Setting.value', CONFIG],
  ['AgendaTemplateItem.guidance', CONFIG],
  ['MatchRuleSet.description', CONFIG],
  ['Project.description', CONFIG],
  ['ProgramEvent.description', CONFIG],
  ['Project.goals', CONFIG],
  ['Requisition.description', CONFIG],
  ['Company.description', 'describes the company, not its contact person (the contact columns are erased)'],
  ['CompanyInquiry.openRoles', "the company's roles, not the enquirer"],
  ['CompanyInquiry.marketplaces', "the company's sales channels, not the enquirer"],
  ['CompanyInquiry.referrer', 'origin+path of the referring page only (src/lib/inquiryAttribution.ts) — no query, no person'],
  ['PostCampaign.dataSource', BUSINESS],
  ['PostCampaign.balancingNote', BUSINESS],
  ['PostCampaign.letterBody', BUSINESS],
  ['PostCampaignRecipient.addressBlock', ERASED], // with the frozen name, where that name is the contact's
  ['ProgramCost.note', BUSINESS],
  // Why an admin rejected or suspended an employer account (#1865) — a decision about the company, not about a person.
  ['Company.rejectionReason', BUSINESS],
  // The employer page's own public copy (#1867), written by the company about itself.
  ['Company.about', BUSINESS],
  ['OrgEntitlement.note', BUSINESS],
  ['PlanChangeRequest.reason', BUSINESS],
  ['PlanChangeRequest.note', BUSINESS],
  ['ExternalCampaignStat.statistics', 'aggregate campaign counts, no person'],
  ['AuditDrain.url', SECRET],
  ['AuditDrain.lastError', OPS],
  ['ExternalConnection.sealedKey', SECRET],
  ['ExternalConnection.profilesPageCursor', SECRET],
  ['ExternalConnection.ignoredPhones', 'shared/office numbers the operator told the sync to skip — not one person'],
  ['ExternalSyncState.pageCursor', SECRET],
  ['RosterFeed.url', SECRET],
  ['RosterFeed.sftpPath', SECRET],
  ['RosterFeed.secretEnc', SECRET],
  ['RosterFeed.pausedReason', OPS],
  ['RosterRun.safetyReason', OPS],
  ['RosterRun.source', OPS],
  ['RosterRun.error', OPS],
  ['Job.lastError', OPS],
  // Webhook delivery log (#1695): the receiver's status text and a truncated response body — the
  // external system's answer to our signed payload, never text written about a person.
  ['WebhookDelivery.error', OPS],
  ['WebhookDelivery.responseBody', OPS],
  // Chat workspace install (#1934): sealed bot tokens, the granted OAuth scope list and ops errors.
  ['ChatWorkspace.botTokenEnc', SECRET],
  ['ChatWorkspace.refreshTokenEnc', SECRET],
  ['ChatWorkspace.scope', CONFIG],
  ['ChatWorkspace.lastError', OPS],
  ['ChatDelivery.error', OPS],
  ['JobRun.error', OPS],
  // The error ledger's stack: function names and file positions of our own code, masked.
  ['ErrorGroup.stack', OPS],
  // A failed automation action's message (#1703): codes and driver errors, never text about a person.
  ['AutomationRun.error', OPS],
  // An admin-authored nudge's message (#1684): programme copy written for an
  // audience, with `{name}` filled per reader at send time — never stored per person.
  ['NudgeRule.bodyEn', CONFIG],
  ['NudgeRule.bodyTr', CONFIG],
  ['NudgeRule.bodyDe', CONFIG],
  // A receiver's answer to a webhook POST and our transport error (#1695):
  // truncated, and it goes with its DomainEvent under the event retention.
  ['WebhookDelivery.responseBody', OPS],
  // A chat workspace connection's sealed tokens, granted scope and last error,
  // and one chat delivery's transport error: the integration's, not a person's.
  ['ChatWorkspace.botTokenEnc', SECRET],
  ['ChatWorkspace.refreshTokenEnc', SECRET],
  ['ChatWorkspace.scope', SECRET],
  ['ChatWorkspace.lastError', OPS],
  ['ChatDelivery.error', OPS],
  ['WebhookDelivery.error', OPS],
  ['BackfillRun.lastError', OPS],
  ['NotificationDelivery.error', OPS],
]);

const list = (s) => s.trim().split(/\s+/);
const VIA_USER = 'deleted or emptied with the row it hangs off, by the parent op in the sweep';
const AUDIT = 'the audit trail is kept by decision (Art. 17(3)(b)/(e)); bounded by its retention entry';
const CODE = 'a code or a key of our own, never words about a person';
const CATALOGUE = 'the name of a thing the organisation made (a tag, a template, a cohort, a role), not of a person';

/** Short columns whose NAME suggests a person: decided in groups, one reason each. */
export const NAMED_DECISIONS = new Map(
  [
    [
      ERASED,
      `User.email User.fullName User.phone User.displayName User.benchedReason
       Source.contactName Source.contactEmail
       NewsletterSend.email CvFile.filename Document.title Document.filename DocumentReview.reviewerEmail
       Company.contactEmail Company.contactName Company.contactPhone Company.contactPosition
       SupportTicket.subject SupportReport.userAgent SupportReport.context SupportReport.reporterNote
       CompanyInquiry.contactName CompanyInquiry.email CompanyInquiry.phone
       CompanyContact.name CompanyContact.email CompanyContact.phone
       PostCampaignRecipient.recipientName
       MentorApplication.fullName MentorApplication.email MentorApplication.phone
       MentorApplication.referenceName MentorApplication.referenceContact MentorApplication.formAnswers
       Offer.equityNote Offer.acceptedIp Offer.acceptedUserAgent
       ProjectTask.title MentorshipRelation.nextActionNote InterviewPanel.title MeetingRequest.topic
       SessionNoteActionItem.text Goal.title InteractionLog.subject Meeting.title MeetingSeries.title
       MeetingGuest.email MeetingGuest.name MeetingAttendance.note
       FollowUpEvent.fromNote FollowUpEvent.toNote
       InvitationToken.email InvitationToken.label UserIdentity.subject UserIdentity.email
       LoginLinkToken.requestIp TrustedDevice.label TrustedDevice.lastIp SignInDevice.label SignInDevice.lastIp
       PushSubscription.userAgent
       AccountLockout.email AccountLockout.lastIp EmailLog.to EmailLog.subject
       ExternalProfileLink.sourceName Application.screeningAnswers
       ReportSubscription.recipientEmail ReportSubscription.recipientName SurveyInvitation.email SavedView.name
       AffiliateApplication.firstName AffiliateApplication.lastName AffiliateApplication.email AffiliateApplication.phone
       ChatIdentity.displayName Subscriber.email`,
    ],
    [VIA_USER, `MessageAttachment.filename MessageAttachment.altText SupportAttachment.filename SupportAttachment.altText
       SupportReportFile.filename GoogleCalendarConnection.googleEmail CalendarConnection.accountEmail`],
    [AUDIT, 'ActivityLog.actorEmail ActivityLog.ip'],
    [CODE, `MentorshipRequest.rematchReason AccountLockout.reason MatchFeedback.reason MatchProposal.unmatchedReason
       OutboundDraft.reason ProgramStepRun.skippedReason NotificationDelivery.skipReason Webhook.disabledReason
       WebhookDelivery.eventName DomainEvent.name Job.name JobLease.name ScheduleState.name MailBudget.name
       IntegrationEvent.detail`],
    [CATALOGUE, `Tag.name NotificationTemplate.subject PipelineStage.label Source.name AnnouncementImage.altText
       Newsletter.subject NewsletterImage.altText IntegrationSource.label PostCampaign.name OfferTemplate.name
       HolidayCalendar.name Holiday.label AutomationRule.name NudgeRule.name ApiKey.name Project.name
       ProjectTaskTemplate.title Cohort.name ProgramStep.payload ProgramStep.title EvaluationTemplate.name
       AgendaTemplate.title AgendaTemplate.summary ProgramEvent.title Requisition.title MatchRound.name MatchRuleSet.name
       ProgramCost.label RosterFeed.name RosterFeed.sftpUsername FormDefinition.title FormField.helpText Survey.title
       SurveyQuestion.helpText SurveyCampaign.name ChatWorkspace.name ExternalAudience.name ExternalMetric.name
       ExternalMetric.integrationName ExternalCampaign.name ExternalCampaignMessage.name ExternalFlow.name`],
    [CONFIG, `Organization.name Organization.brandName Organization.supportEmail Organization.welcomeTitle
       Organization.billingEmail`],
    [BUSINESS, `Company.name Company.address CompanyInquiry.companyName AffiliateCustomer.partnerLabel
       AffiliateCustomer.sourceName`],
    [OPS, 'JobRun.summary ErrorGroup.message'],
    ["a mentor's opening hours, their own calendar copy; anonymise is offered for mentees only and a hard delete cascades it",
      'AvailabilitySlot.note AvailabilityException.reason'],
    ['the UWG § 7 proof, kept for 3 years after the erasure (contactPermissionProof)', 'ContactPermission.address'],
    ['the suppression list and its webhook log must outlive erasure, or a bounced address is mailed again',
      'EmailSuppression.email EmailDeliveryEvent.email'],
    ['a hash, kept on the tombstone so the next sync does not import the person again', 'ExternalProfileLink.emailHash'],
    ['the party to the payouts, kept with the bookkeeping record', 'AffiliatePartner.displayName AffiliatePartner.contactEmail'],
    ['why the commission stayed with the partner after a refund: an admin\'s note on the bookkeeping record, kept with it', 'AffiliateRefund.reason'],
    ['why a commission taken over from the previous system is what it is (#4740): an admin\'s note on the bookkeeping record, kept with it, never shown to the partner', 'AffiliateCommission.calculationNote'],
    ['the event outbox: bounded by the domainEvent retention entry (90 days)', 'DomainEvent.payload'],
    ['queued mail is forgotten by forgetQueuedMail() (src/lib/mailOutbox.ts); other payloads carry ids', 'Job.payload'],
  ].flatMap(([decision, columns]) => list(columns).map((c) => [c, decision])),
);

/** The shared reasons that mean "no person and no secret in it": what the preview sanitiser may leave (#4577). */
export const NOT_ABOUT_A_PERSON = new Set([CONFIG, OPS, BUSINESS, CODE, CATALOGUE]);

/** Tables that cascade from `User` and that anonymise leaves in place: ids, dates and codes under an anonymous row. */
const NOT_A_MENTEE = 'belongs to a mentor, an admin or a company user; anonymise is offered for mentees only';
const MEMBERSHIP = 'an id and dates: which thread, project or pair the anonymous row belongs to — the history anonymise exists to keep';
export const KEPT_ON_ANONYMISE = new Map(
  [
    [NOT_A_MENTEE, `AdminScopeGrant AvailabilityException AvailabilitySlot CompanyMembership MentorBookingPolicy ProgramEvent StageSla`],
    [MEMBERSHIP, 'ConversationParticipant ProjectMember RelationParticipant EventRegistration CompanyNeedAlert UserTag'],
    ['proof that terms were accepted: version, date and keyed hashes, no name', 'ContributorTermsAcceptance MentoringAgreementAcceptance'],
    ['send-once stamps and checklist state: ids and dates', 'DocumentRequirementReminder WeeklyReportReminder MenteeOnboarding UserGuidanceState'],
  ].flatMap(([reason, models]) => list(models).map((m) => [m, reason])),
);

export const PERSON_COLUMN =
  /(email|phone|name$|contact|address$|note$|notes$|label$|title$|comment|answers|reason$|userAgent|ip$|recipient|message$|text$|^to$|summary|topic|subject$|detail|payload|context$)/i;

const lc = (s) => s[0].toLowerCase() + s.slice(1);

/** Every free-text column, as `Model.field`. Comment lines are skipped. */
export function textColumns(schema) {
  const out = [];
  let model = null;
  for (const raw of schema.split('\n')) {
    const line = raw.trim();
    const m = /^model\s+(\w+)\s*\{/.exec(line);
    if (m) {
      model = m[1];
      continue;
    }
    if (line === '}') {
      model = null;
      continue;
    }
    if (!model || line.startsWith('//')) continue;
    const f = /^(\w+)\s+String\??\s.*@db\.(?:Text|MediumText|LongText)\b/.exec(line);
    if (f) out.push(`${model}.${f[1]}`);
  }
  return out;
}

/** String/Json columns whose name suggests a person and that are not `@db.Text` (those have their own rule). */
export function namedColumns(schema) {
  const text = new Set(textColumns(schema));
  return columnsMatching(schema, /^(\w+)\s+(?:String|Json)\b/).filter((c) => {
    const field = c.split('.')[1];
    // An id or a stored code is a reference, not a value.
    return !text.has(c) && PERSON_COLUMN.test(field) && !/(Id|Code)$/.test(field);
  });
}

function columnsMatching(schema, re) {
  const out = [];
  for (const [, model, body] of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    for (const line of body.split('\n').map((l) => l.trim())) {
      if (line.startsWith('//')) continue;
      const f = re.exec(line);
      if (f) out.push(`${model}.${f[1]}`);
    }
  }
  return out;
}

/** Models with a foreign key to `User` that a hard delete removes by itself. */
export function cascadingModels(schema) {
  return [...new Set(columnsMatching(schema, /^(\w+)\s+User\??\s+@relation\(.*onDelete:\s*Cascade/).map((c) => c.split('.')[0]))];
}

/** The sweep without `hardDeleteUser`: what an anonymised account actually gets. */
export function withoutHardDelete(source) {
  const start = source.indexOf('export async function hardDeleteUser');
  if (start < 0) return source;
  const end = source.indexOf('\n}\n', start);
  return source.slice(0, start) + source.slice(end + 3);
}

export function checkCascades(schema, source, kept = KEPT_ON_ANONYMISE) {
  const errors = [];
  const anonymise = withoutHardDelete(source);
  const models = cascadingModels(schema);
  for (const model of models) {
    const touched = new RegExp(`prisma\\.${lc(model)}\\.(delete|update)`).test(anonymise);
    if (touched && kept.has(model)) errors.push(`${model}: anonymise touches it — remove the entry in KEPT_ON_ANONYMISE.`);
    if (!touched && !kept.has(model)) {
      errors.push(
        `${model}: cascades from User, so a hard delete removes it and an anonymised account keeps it. ` +
          'Delete or empty it in anonymizeUser (cascadeOnlyOps), or give the reason in KEPT_ON_ANONYMISE.',
      );
    }
  }
  for (const model of kept.keys()) {
    if (!models.includes(model)) errors.push(`${model}: in KEPT_ON_ANONYMISE, but it does not cascade from User — remove the stale entry.`);
  }
  return { errors, models: models.length };
}

export function check(schema, erasureSource, decisions = DECISIONS, columns = textColumns(schema)) {
  const errors = [];
  const present = new Set(columns);
  for (const col of columns) {
    if (!decisions.has(col)) {
      errors.push(
        `${col}: a column that may hold a person, with no erasure decision. Reach it in src/lib/accountErasure.ts ` +
          `(and list it as ERASED here), or add it here with the reason it is not about a person.`,
      );
      continue;
    }
    if (decisions.get(col) !== ERASED) continue;
    const [model, field] = col.split('.');
    const touched = erasureSource.includes(`prisma.${lc(model)}.`);
    const named = new RegExp(`\\b${field}\\b`).test(erasureSource);
    const deleted = erasureSource.includes(`${lc(model)}.deleteMany`) || erasureSource.includes(`${lc(model)}.delete(`);
    if (!touched || !(named || deleted)) {
      errors.push(`${col}: listed as ERASED, but no erasure module touches prisma.${lc(model)} for it.`);
    }
  }
  for (const col of decisions.keys()) {
    if (!present.has(col)) errors.push(`${col}: listed here but not such a column in the schema — remove the stale entry.`);
  }
  return { errors, columns: columns.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const schema = readFileSync(SCHEMA_FILE, 'utf8');
  const source = ERASURE_FILES.map((f) => readFileSync(f, 'utf8')).join('\n');
  const { errors, columns } = check(schema, source);
  const named = check(schema, source, NAMED_DECISIONS, namedColumns(schema));
  const cascades = checkCascades(schema, source);
  errors.push(...named.errors, ...cascades.errors);
  if (errors.length) {
    console.error(`check-erasure-coverage: ${errors.length} problem(s)\n`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    console.error('\nSee the COVERAGE block in src/lib/accountErasure.ts and docs/pii-access-lifecycle.md.');
    process.exit(1);
  }
  const erased = [...DECISIONS.values()].filter((v) => v === ERASED).length;
  console.log(`check-erasure-coverage: ${columns} free-text columns, ${erased} erased, ${columns - erased} kept with a reason; ` +
      `${named.columns} short columns and ${cascades.models} cascading tables decided.`);
}
