// What a candidate merge does with every row that names a person or a
// mentorship relation (#4285) — the inventory mergeUsers() runs on.
//
// WHY A DECLARED INVENTORY
//   The merge ends with `user.delete()`, and almost everything about a person
//   hangs off that row with `onDelete: Cascade`. A table the merge does not
//   name is therefore not an error: its rows are deleted, silently, inside the
//   one operation nobody can undo. #841 wrote the list once; by #4285 the
//   schema had gained applications, placements, attendance, session notes, tags
//   and custom fields, and every one of them went with the absorbed record.
//
//   So the decision per column is data, here, and
//   scripts/test/merge-coverage.test.mjs compares it with prisma/schema.prisma:
//   a new column that references a User or a MentorshipRelation fails the build
//   until somebody writes down what a merge does with it.
//
// Pure: no Prisma import, so the test can load it.

/** `[model delegate, column]` */
export type RepointColumn = readonly [model: string, column: string];

export interface UniqueRepoint {
  model: string;
  column: string;
  /**
   * The other columns of each unique key the re-point could run into. A row
   * whose key the survivor already holds is dropped (the survivor's stays); a
   * key whose other columns are all NULL cannot collide and is skipped.
   */
  keys: readonly (readonly string[])[];
}

// ── Columns that name a USER ─────────────────────────────────────────────────

/** No unique key in the way: one updateMany each. */
export const USER_REPOINT: readonly RepointColumn[] = [
  ['user', 'referredById'],
  ['user', 'managerId'],
  ['pageView', 'userId'],
  ['notification', 'userId'],
  ['notificationDelivery', 'userId'],
  ['personalNote', 'userId'],
  ['document', 'ownerId'],
  ['document', 'uploaderId'],
  ['supportTicket', 'requesterId'],
  ['supportTicket', 'assignedAdminId'],
  ['supportMessage', 'senderId'],
  ['supportReport', 'userId'],
  ['mentorshipRequest', 'decidedById'],
  ['mentorshipRequest', 'cancelledById'],
  ['mentorshipRequest', 'preferredMentorId'],
  ['mentorApplication', 'decidedById'],
  ['mentorApplication', 'screenedById'],
  ['mentorOffer', 'mentorId'],
  ['mentorOffer', 'menteeId'],
  ['companyInquiry', 'handledById'],
  ['company', 'accountOwnerId'],
  ['accountNote', 'authorId'],
  ['personNote', 'userId'],
  ['personNote', 'authorId'],
  ['externalProfileLink', 'leadUserId'],
  ['outboundDraft', 'recipientUserId'],
  ['offer', 'createdById'],
  ['offer', 'decidedById'],
  ['placement', 'menteeId'],
  ['programCost', 'createdById'],
  ['applicationEvent', 'actorId'],
  ['project', 'ownerUserId'],
  ['projectTask', 'assigneeId'],
  ['projectTask', 'createdById'],
  ['projectTaskTemplate', 'createdById'],
  ['projectJoinRequest', 'decidedById'],
  ['availabilitySlot', 'mentorId'],
  ['availabilityException', 'mentorId'],
  // AI artefacts about the person travel with them (#2044).
  ['aiArtifact', 'subjectUserId'],
  ['aiArtifact', 'createdById'],
  ['aiUsage', 'userId'],
  ['practiceSession', 'userId'],
  ['relationNote', 'authorId'],
  ['relationLifecycleEvent', 'changedById'], // Restrict: left behind, it refuses the final delete
  ['kudo', 'senderId'],
  ['kudo', 'recipientId'],
  ['statusChange', 'changedById'],
  ['interactionLog', 'authorId'],
  ['followUpEvent', 'actorId'],
  ['followUpEvent', 'fromUserId'],
  ['followUpEvent', 'toUserId'],
  ['followUpImage', 'uploaderId'],
  ['sessionAgenda', 'createdById'],
  ['sessionNote', 'createdById'],
  ['sessionNoteRevision', 'authorId'],
  ['agendaTemplate', 'createdById'],
  ['messageTemplate', 'ownerId'],
  ['messageTemplate', 'createdById'],
  ['message', 'senderId'],
  ['announcement', 'sentById'],
  ['plannedEmail', 'senderId'],
  ['newsletterSend', 'userId'],
  // PRIVATE goals are readable by their author alone (#1858): with the old id
  // on them nobody could open them again.
  ['goal', 'createdById'],
  ['evaluation', 'authorId'],
  ['evaluation', 'subjectId'],
  ['interviewPanel', 'subjectId'],
  ['interviewRequest', 'decidedById'],
  ['interviewRequest', 'cancelledById'],
  ['candidateOutreach', 'decidedById'],
  ['mentorQuestion', 'askedById'],
  ['meetingRequest', 'requestedById'],
  ['meeting', 'createdById'],
  ['meeting', 'cancelledById'],
  ['meeting', 'endedById'],
  ['meetingSeries', 'createdById'],
  ['meetingOccurrenceEnd', 'endedById'],
  ['meetingGuest', 'invitedById'],
  ['meetingAttendance', 'recordedById'],
  ['programEvent', 'hostId'],
  ['programEvent', 'createdById'],
  ['matchFeedback', 'menteeId'],
  ['matchFeedback', 'actorId'],
  ['matchDecision', 'menteeId'],
  ['matchDecision', 'mentorId'],
  ['matchProposal', 'mentorId'],
  ['surveyInvitation', 'userId'],
  ['surveyResponse', 'respondentId'],
  ['reportSubscription', 'recipientUserId'],
  ['reportSubscription', 'createdById'],
  ['userSkillLevelChange', 'changedById'],
  ['safeguardingFlag', 'reviewedById'],
  ['rosterRowResult', 'userId'],
  ['apiKey', 'createdById'],
  ['invitationToken', 'invitedById'],
  ['invitationToken', 'mentorId'],
  ['invitationToken', 'menteeId'],
  ['weeklyReport', 'reviewedById'],
  ['weeklyReportReminder', 'recipientId'],
  ['requisition', 'ownerId'],
  ['activityLog', 'actorId'],
  ['auditLog', 'actorId'],
];

/** A unique key is in the way: the survivor's row wins, the rest moves. */
export const USER_REPOINT_UNIQUE: readonly UniqueRepoint[] = [
  { model: 'userTag', column: 'userId', keys: [['tagId']] },
  { model: 'userAttributeValue', column: 'userId', keys: [['attributeId']] },
  { model: 'formResponse', column: 'userId', keys: [['definitionId', 'fieldKey']] },
  { model: 'userGuidanceState', column: 'userId', keys: [['key']] },
  { model: 'contributorTermsAcceptance', column: 'userId', keys: [['termsKey', 'version', 'projectId']] },
  { model: 'mentoringAgreementAcceptance', column: 'userId', keys: [['relationId', 'version']] },
  { model: 'meetingAttendance', column: 'userId', keys: [['meetingId'], ['seriesId', 'occurrenceAt']] },
  { model: 'meetingFeedback', column: 'raterId', keys: [['meetingId']] },
  { model: 'requisitionFit', column: 'menteeId', keys: [['requisitionId']] },
  { model: 'matchFeedback', column: 'mentorId', keys: [['batchId']] },
  { model: 'matchProposal', column: 'menteeId', keys: [['roundId']] },
  { model: 'interviewPanelMember', column: 'userId', keys: [['panelId']] },
  { model: 'companyMembership', column: 'userId', keys: [['companyId']] },
  { model: 'savedView', column: 'createdById', keys: [['orgId', 'surface', 'name']] },
  // Send markers: moving them is what stops a second survey or nudge.
  { model: 'surveyCampaignSend', column: 'userId', keys: [['campaignId', 'periodKey']] },
  { model: 'nudgeSend', column: 'userId', keys: [['ruleId', 'dedupeKey']] },
];

/** Handled by code of their own in mergeUsers() — and what that code does. */
export const USER_SPECIAL: Readonly<Record<string, string>> = {
  'UserConsent.userId': 'a revocation on either record stays revoked',
  'AvatarFile.userId': 'one per person: moved when the survivor has none',
  'CvFile.userId': 'one per person: moved when the survivor has none',
  'MentorBookingPolicy.mentorId': 'one per person: moved when the survivor has none',
  'AffiliatePartner.userId': 'one per person: moved when the survivor has none',
  'UserSkill.userId': 'moveUserSkills(): the better-backed level wins',
  'RelationParticipant.userId': 'one seat per relation',
  'DocumentRequirementReminder.menteeId': 'delivery marker, unique over both user columns',
  'DocumentRequirementReminder.recipientId': 'delivery marker, unique over both user columns',
  'CompanyNeedAlert.menteeId': 'one alert per company',
  'CompanyInterest.menteeId': 'scopeKey embeds the id and is recomputed',
  'InterviewRequest.menteeId': 'activeKey embeds the id and is recomputed',
  'Application.menteeId': 'one per role: the open, then the furthest one stays and takes the history of the other',
  'CandidateOutreach.menteeId': 'one per company: the answer the person gave wins, a refusal first',
  'EventRegistration.userId': 'mergeRegistrations(): the seat count has one writer',
  'ProjectMember.userId': 'the stronger role stays',
  'ProjectJoinRequest.userId': 'the further decision stays',
  'MenteeOnboarding.mentorId': 'the checklists are united',
  'MenteeOnboarding.menteeId': 'the checklists are united',
  'MessageReaction.userId': 'one per emoji',
  'MessageHiddenFor.userId': 'one per message',
  'ConversationParticipant.userId': 'one seat per conversation, directKey recomputed',
  'MentorshipRelation.mentorId': 'relations of the same pair collapse into one',
  'MentorshipRelation.menteeId': 'relations of the same pair collapse into one',
  'MentorshipRequest.menteeId': 'only the newest pending request stays',
};

const LOGIN =
  "belongs to the absorbed LOGIN, not to the person: moving it would let that account's credentials open the surviving one";
const ADMIN_ACT = 'stamped by an administrator or a company user; a MENTEE record never appears here';
const DERIVED = 'computed from the profile and rebuilt from the merged one';

/** Deliberately left to go with the absorbed row, or to keep the old id. */
export const USER_LEFT: Readonly<Record<string, string>> = {
  'PasswordResetToken.userId': LOGIN,
  'EmailVerificationToken.userId': LOGIN,
  'LoginLinkToken.userId': LOGIN,
  'TrustedDevice.userId': LOGIN,
  'SignInDevice.userId': LOGIN,
  'TwoFactorRecoveryCode.userId': LOGIN,
  'UserIdentity.userId': LOGIN,
  'SsoAuthRequest.linkUserId': LOGIN,
  'SsoLoginGrant.userId': LOGIN,
  'ChatLoginGrant.userId': LOGIN,
  'ChatIdentity.userId': LOGIN,
  'SessionRefreshGrant.userId': LOGIN,
  'AccountLockout.userId': LOGIN,
  'PushSubscription.userId': 'a device signed in to the absorbed account; it registers again at the next sign-in',
  'NativePushToken.userId': 'a device signed in to the absorbed account; it registers again at the next sign-in',
  'GoogleCalendarConnection.userId': 'an OAuth grant of the absorbed account; the person connects the calendar again',
  'CalendarConnection.userId': 'an OAuth grant of the absorbed account; the person connects the calendar again',
  'AdminScopeGrant.userId': 'admin rights are never inherited through a merge',
  'StageSla.mentorId': 'a per-mentor target; the scope key embeds the id and a MENTEE has none',
  'ProfileDigest.userId': DERIVED,
  'DomainEvent.actorId': 'an immutable event: it says what happened to which id at the time',
  'DomainEvent.subjectId': 'an immutable event: it says what happened to which id at the time',
  'DuplicateDismissal.dismissedById': ADMIN_ACT,
  'SettingChange.actorId': ADMIN_ACT,
  'Organization.archivedById': ADMIN_ACT,
  'Organization.deletionRequestedById': ADMIN_ACT,
  'Tag.createdById': ADMIN_ACT,
  'UserTag.addedById': ADMIN_ACT,
  'CompanyTag.addedById': ADMIN_ACT,
  'Skill.createdById': ADMIN_ACT,
  'UserSkill.verifiedById': ADMIN_ACT,
  'UnmappedSkillTerm.resolvedById': ADMIN_ACT,
  'NotificationTemplate.updatedById': ADMIN_ACT,
  'SlaBreach.acknowledgedById': ADMIN_ACT,
  'User.benchedById': ADMIN_ACT,
  'MentoringAgreement.createdById': ADMIN_ACT,
  'Newsletter.createdById': ADMIN_ACT,
  'Company.verifiedById': ADMIN_ACT,
  'SupportReport.screenshotSharedById': ADMIN_ACT,
  'ContactPermission.grantedById': ADMIN_ACT,
  'PostCampaign.createdById': ADMIN_ACT,
  'CandidateOutreach.requestedById': ADMIN_ACT,
  'AutomationRule.createdById': ADMIN_ACT,
  'NudgeRule.createdById': ADMIN_ACT,
  'ProgramEligibilityRule.createdById': ADMIN_ACT,
  'MentorshipRelation.assignedById': ADMIN_ACT,
  'InterviewPanel.createdById': ADMIN_ACT,
  'InterviewPanel.outcomeById': ADMIN_ACT,
  'ProgramEvent.cancelledById': ADMIN_ACT,
  'EventRegistration.attendanceRecordedById': ADMIN_ACT,
  'EmailSuppression.releasedById': ADMIN_ACT,
  'AdminScopeGrant.createdById': ADMIN_ACT,
  'ExternalConnection.connectedById': ADMIN_ACT,
  'OutboundDraft.decidedById': ADMIN_ACT,
  'RelationValue.updatedById': ADMIN_ACT,
  'MatchRound.createdById': ADMIN_ACT,
  'MatchRound.publishedById': ADMIN_ACT,
  'MatchProposal.updatedById': ADMIN_ACT,
  'MatchDecision.decidedById': ADMIN_ACT,
  'OrgEntitlement.grantedById': ADMIN_ACT,
  'PlanChangeRequest.requestedById': ADMIN_ACT,
  'PlanChangeRequest.handledById': ADMIN_ACT,
  'RosterRun.approvedById': ADMIN_ACT,
  'AffiliateApplication.decidedById': ADMIN_ACT,
  'AffiliatePartnerTerms.createdById': ADMIN_ACT,
  'AffiliatePayment.enteredById': ADMIN_ACT,
  'AffiliateCustomer.manualTierSetById': ADMIN_ACT,
  'AffiliatePayout.paidById': ADMIN_ACT,
  'AffiliateRefund.enteredById': ADMIN_ACT,
  'AffiliateClawbackSettlement.createdById': ADMIN_ACT,
  'AffiliateRepaymentRequest.createdById': ADMIN_ACT,
  'AffiliateRepayment.createdById': ADMIN_ACT,
  'ChatWorkspace.installedById': ADMIN_ACT,
  'CompanyMembership.invitedById': ADMIN_ACT,
  'Placement.creditedMentorId': ADMIN_ACT,
  'ChatIdentity.externalUserId': 'the id in the chat product, not a user of ours',
};

// ── Columns that name a RELATION (two relations of one pair collapsing) ──────

export const RELATION_REPOINT: readonly RepointColumn[] = [
  ['message', 'relationId'],
  ['offer', 'relationId'],
  ['evaluation', 'relationId'],
  ['mentorQuestion', 'relationId'],
  ['meetingRequest', 'relationId'],
  ['relationNote', 'relationId'],
  ['kudo', 'relationId'],
  ['goal', 'relationId'],
  ['meeting', 'relationId'],
  ['meetingSeries', 'relationId'],
  ['meetingAttendance', 'relationId'],
  ['meetingFeedback', 'relationId'],
  ['sessionAgenda', 'relationId'],
  ['sessionNote', 'relationId'],
  ['statusChange', 'relationId'],
  ['relationLifecycleEvent', 'relationId'],
  ['followUpImage', 'relationId'],
  ['mentorshipRequest', 'replacesRelationId'],
  ['mentorshipRelation', 'previousRelationId'],
  ['projectTask', 'relationId'],
  ['aiArtifact', 'relationId'],
  ['automationRun', 'relationId'],
  ['matchProposal', 'relationId'],
  ['matchDecision', 'relationId'],
  ['surveyResponse', 'relationId'],
  ['surveyCampaignSend', 'relationId'],
];

export const RELATION_REPOINT_UNIQUE: readonly UniqueRepoint[] = [
  // The same imported entry or the same mail on both relations is one contact.
  { model: 'interactionLog', column: 'relationId', keys: [['sourceRef']] },
  { model: 'followUpEvent', column: 'relationId', keys: [['dedupeKey']] },
  { model: 'mentoringAgreementAcceptance', column: 'relationId', keys: [['userId', 'version']] },
  { model: 'evaluationDue', column: 'relationId', keys: [['type']] },
  { model: 'programStepRun', column: 'relationId', keys: [['stepId']] },
  { model: 'slaBreach', column: 'relationId', keys: [['dueAt']] },
  { model: 'trialReminder', column: 'relationId', keys: [['threshold']] },
  { model: 'relationHealthSnapshot', column: 'relationId', keys: [['takenOn']] },
  { model: 'weeklyReport', column: 'relationId', keys: [['weekStart']] },
  { model: 'weeklyReportReminder', column: 'relationId', keys: [['weekStart']] },
];

export const RELATION_SPECIAL: Readonly<Record<string, string>> = {
  'RelationParticipant.relationId': 'seats beyond the pair move; the pair has its own on the survivor',
  'RelationValue.relationId': "one deal value per relation: moved when the survivor has none, else the survivor's stays",
  'Placement.relationId': 'one per relation, and money: two placed relations both stay; two running ones refuse the merge (placement_conflict)',
};

// ── Fields of the collapsing relation the survivor lacks ─────────────────────

/** Copied together or not at all: half a trial period or a dateless note says nothing. */
export const RELATION_COPY_IF_EMPTY: readonly (readonly string[])[] = [
  ['companyId'],
  ['projectId'],
  ['cohortId'],
  ['trialEndsAt', 'trialStartedAt'],
  ['contractEndsAt'],
  ['nextActionAt', 'nextActionNote', 'nextActionType', 'nextActionTime'],
  ['expectedEndDate'],
  ['closurePlan'],
];

/** The groups above whose FIRST field the survivor lacks and the other one has. */
export function relationFieldsToCopy(survivor: Record<string, unknown>, loser: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const group of RELATION_COPY_IF_EMPTY) {
    const lead = group[0];
    if (survivor[lead] != null || loser[lead] == null) continue;
    for (const field of group) data[field] = loser[field] ?? null;
  }
  return data;
}

// ── Two rows for the same thing: which one stays ─────────────────────────────

const APPLICATION_RANK = ['WITHDRAWN', 'REJECTED', 'APPLIED', 'SCREENING', 'SHORTLISTED', 'INTERVIEW', 'OFFER', 'HIRED'];

/** Two applications for one role: an open or successful one beats a closed one, then the further one. Ties keep `a`. */
export function keepsFirstApplication(a: { stage: string }, b: { stage: string }): boolean {
  return APPLICATION_RANK.indexOf(a.stage) >= APPLICATION_RANK.indexOf(b.stage);
}

const OUTREACH_RANK = ['PENDING', 'APPROVED', 'DECLINED', 'REVOKED'];

/**
 * Two contact requests of one company: the person's own answer beats an open
 * question, and a no beats a yes — a merge must never hand a company a
 * permission the person refused or took back.
 */
export function keepsFirstOutreach(a: { status: string }, b: { status: string }): boolean {
  return OUTREACH_RANK.indexOf(a.status) >= OUTREACH_RANK.indexOf(b.status);
}
