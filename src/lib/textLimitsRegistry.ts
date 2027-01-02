/**
 * Which TEXT_LIMITS constant guards which database column (#1433, #2262).
 *
 * WHY IT IS A MODULE AND NOT A LIST INSIDE THE TEST
 *   This map started life inside `e2e/text-limits-columns.unit.spec.ts`, which
 *   made it Playwright-only: the invariant it encodes — *no zod cap may be
 *   wider than the column behind it* — was checked in the scheduled full suite
 *   and nowhere in the PR gate. A cap that is too wide does not fail a test, it
 *   500s in production the first time somebody pastes a long line, so it wants
 *   to fail on the PR that writes it. `npm run check:text-limits` reads this
 *   file directly under Node's type stripping; the spec still reads it too, for
 *   the behavioural half (a zod schema built from the constant accepts the
 *   column's capacity exactly and rejects one character more).
 *
 * WHAT THE CHECK DOES AND DOES NOT COVER — read this before trusting it
 *   COVERED, in both directions, for every model listed below:
 *     - every `String` column of that model is accounted for: either a
 *       constant, or an exemption with a written reason;
 *     - no stale entry for a column the schema no longer has;
 *     - the constant fits what the column can actually hold, parsed out of
 *       prisma/schema.prisma rather than retyped here;
 *     - every file named in `files` references the constant, so a route cannot
 *       quietly go back to an inline number.
 *   NOT COVERED:
 *     - a model that is not in this map at all. Adding one is the point of the
 *       registry, and it is the honest limit of the guard: it stops the listed
 *       surfaces from drifting, it does not discover new ones.
 *     - a TEXT_LIMITS constant with no row here (they are not all
 *       column-backed — several bound e-mail bodies or composed strings).
 *       Closing that direction needs every constant to declare what it guards;
 *       tracked separately rather than half-done here.
 */
import type { TextLimitKey } from '@/lib/textLimits';

export type Guard =
  /** The constant that bounds this column, and every file that must use it. */
  | { limit: TextLimitKey; files: string[] }
  /** Not free text a user types — say why, so the next reader can disagree. */
  | { exempt: string };

/** A cuid the server generates, or a foreign key that has to match a real row. */
export const ID: Guard = { exempt: 'an id — server-generated, or matched against an existing row' };

/** Set by the server from the session/upload, never typed into a form. */
const SERVER_SET: Guard = { exempt: 'written by the server, not by a user' };

/** One of a fixed set of values, bounded by the enum rather than by a length. */
const ENUMERATED: Guard = { exempt: 'a value from a fixed set — bounded by the set, not by a length' };

const COMPANY_WRITERS = [
  'src/app/api/companies/route.ts',
  'src/app/api/companies/[id]/route.ts',
  'src/components/forms/CompanyForm.tsx',
];
const TASK_WRITERS = [
  'src/app/api/todos/route.ts',
  'src/app/api/projects/[id]/tasks/route.ts',
  'src/app/api/project-tasks/[taskId]/route.ts',
  'src/app/api/goals/[id]/subtasks/route.ts',
  'src/components/GoalSubtasks.tsx',
  'src/components/todos/MyTodos.tsx',
  'src/components/todos/PersonTodos.tsx',
  'src/components/todos/TodoRow.tsx',
];
const TEMPLATE_WRITERS = [
  'src/lib/goalTemplates.ts',
  'src/app/api/admin/goal-templates/route.ts',
  'src/app/api/projects/[id]/task-templates/route.ts',
];
const PROJECT_WRITERS = ['src/app/api/projects/route.ts', 'src/app/api/projects/[id]/route.ts'];
const GOAL_WRITERS = ['src/app/api/goals/route.ts', 'src/app/api/goals/[id]/route.ts'];
const ORG_WRITERS = ['src/app/api/admin/organizations/route.ts'];
const PROFILE_WRITERS = ['src/app/api/profile/route.ts', 'src/components/ProfileForm.tsx'];
// The two doors that create a mentee with contact and study details.
const MENTEE_WRITERS = [
  'src/app/api/apply/route.ts',
  'src/components/forms/ApplyForm.tsx',
  'src/app/api/mentor/mentees/route.ts',
  'src/app/mentor/mentees/new/page.tsx',
];
const ACCOUNT_WRITERS = [
  'src/app/api/register/route.ts',
  'src/app/auth/register/RegisterClient.tsx',
  'src/app/api/admin/company-users/route.ts',
  'src/app/admin/companies/page.tsx',
  'src/app/api/admin/source-users/route.ts',
  'src/app/admin/sources/page.tsx',
];
const MEETING_WRITERS = [
  'src/app/api/meetings/route.ts',
  'src/app/api/meetings/[id]/route.ts',
  'src/app/api/meetings/instant/route.ts',
  'src/app/api/interview-requests/[id]/schedule/route.ts',
  'src/lib/meetingRequestCreate.ts',
  'src/components/MeetingsManager.tsx',
  'src/components/MeetingSchedulerPanel.tsx',
  'src/components/meeting/MeetingLauncher.tsx',
  'src/app/sales/calendar/PlanMeetingDialog.tsx',
];
// The marketing account import (#2406) is the only writer of the four account
// columns #2405/#2407 added; its validator carries their caps.
const MARKETING_IMPORT_WRITERS = ['src/lib/marketingImport.ts'];
// The address book (#2442): one validator for every contact write.
const CONTACT_WRITERS = ['src/lib/companyContactsAccess.ts'];

export const COLUMN_GUARDS: Record<string, Record<string, Guard>> = {
  Company: {
    id: ID,
    orgId: ID,
    accountOwnerId: ID,
    name: { limit: 'companyName', files: COMPANY_WRITERS },
    description: { limit: 'companyDescription', files: COMPANY_WRITERS },
    contactEmail: { limit: 'companyContactEmail', files: COMPANY_WRITERS },
    industry: { limit: 'companyIndustry', files: COMPANY_WRITERS },
    logoUrl: { limit: 'companyLogoUrl', files: ['src/app/api/companies/route.ts', 'src/app/api/companies/[id]/route.ts'] },
    size: { limit: 'companySize', files: COMPANY_WRITERS },
    address: { limit: 'companyAddress', files: COMPANY_WRITERS },
    // No company FORM writes these yet (#2405/#2407): the importer's validator
    // is the writer that has to carry their caps. A form that starts offering
    // them adds itself here beside the importer.
    contactName: { limit: 'companyContactName', files: MARKETING_IMPORT_WRITERS },
    contactPhone: { limit: 'companyContactPhone', files: MARKETING_IMPORT_WRITERS },
    contactPosition: { limit: 'companyContactPosition', files: CONTACT_WRITERS },
    vatId: { limit: 'companyVatId', files: MARKETING_IMPORT_WRITERS },
    country: { limit: 'companyCountry', files: MARKETING_IMPORT_WRITERS },
    externalId: {
      exempt:
        'no person ever types it (#2446 is the column; the nightly usage sync that stamps it is #2447, the account-event ingest #2450). The machine feeds match on it and fill it as a gap, so the cap belongs on their validator, which the data contracts fix at the column width: docs/usage-feed.md and docs/integrations/account-events.md (EXTERNAL_ID_MAX in src/lib/accountEventRule.ts, enforced by src/lib/accountEventSchema.ts). A form or route that ever offers this field to a person replaces this exemption with a limit.',
    },
    productPlan: {
      exempt:
        'written by the account-event writer only (#2846): the feed carries the plan as 1–40 characters of A–Z a–z 0–9 . _ - (src/lib/accountEventSchema.ts), the width of this column. No person and no form writes it.',
    },
    // The public employer page (#1867).
    // Written only by the company PUT (the admin form and the company's own profile page post to it).
    about: { limit: 'companyAbout', files: ['src/app/api/companies/[id]/route.ts'] },
    websiteUrl: { limit: 'companyWebsiteUrl', files: ['src/app/api/companies/[id]/route.ts'] },
    slug: SERVER_SET,
    // Employer verification (#1865).
    verificationStatus: ENUMERATED,
    verifiedById: ID,
    signupDomain: SERVER_SET,
    rejectionReason: { limit: 'companyVerificationReason', files: ['src/app/api/admin/companies/[id]/verification/route.ts'] },
    createdBySource: {
      exempt:
        'written by the server only (#2959): the account-event writer stamps the slug of the registered IntegrationSource it resolved, and a slug is 2–40 characters by SOURCE_SLUG_PATTERN (src/lib/accountEventRule.ts), the width of this column and of IntegrationEvent.provider. No person and no request body writes it.',
    },
  },
  AccountNote: {
    id: ID,
    orgId: ID,
    companyId: ID,
    authorId: ID,
    body: { limit: 'accountNote', files: ['src/app/api/companies/[id]/notes/route.ts'] },
    kind: { exempt: 'one of ACCOUNT_NOTE_KINDS, refused otherwise (src/lib/accountNoteRule.ts)' },
  },
  CompanyContact: {
    id: ID,
    orgId: ID,
    companyId: ID,
    name: { limit: 'companyContactName', files: CONTACT_WRITERS },
    email: { limit: 'companyContactEmail', files: CONTACT_WRITERS },
    phone: { limit: 'companyContactPhone', files: CONTACT_WRITERS },
    position: { limit: 'companyContactPosition', files: CONTACT_WRITERS },
  },
  CompanyNeed: {
    id: ID,
    companyId: ID,
    // No writer since #1875: open positions are Requisitions, and the table
    // waits for its drop (the contract step). Only the deploy converter reads it.
    position: { exempt: 'no writer since #1875 — CompanyNeed is read-only legacy data awaiting its drop; open positions are Requisitions.' },
    period: { exempt: 'no writer since #1875 — CompanyNeed is read-only legacy data awaiting its drop; open positions are Requisitions.' },
  },
  ProjectTask: {
    id: ID,
    projectId: ID,
    assigneeId: ID,
    createdById: ID,
    templateId: ID,
    goalId: ID,
    relationId: ID,
    companyId: ID,
    repeatedFromId: ID,
    title: { limit: 'todoTitle', files: TASK_WRITERS },
  },
  ProjectTaskTemplate: {
    id: ID,
    projectId: ID,
    createdById: ID,
    orgId: ID,
    // The same constant as ProjectTask.title, and not by coincidence: a
    // template's wording is written into a task's title unchanged.
    title: { limit: 'todoTitle', files: TEMPLATE_WRITERS },
  },

  // ── Added by #2262 ────────────────────────────────────────────────────────
  Project: {
    id: ID,
    orgId: ID,
    ownerUserId: ID,
    ownerCompanyId: ID,
    contributorTermsKey: { exempt: 'a key from src/lib/contributorTerms, capped at 60 by its own schema' },
    name: { limit: 'projectName', files: PROJECT_WRITERS },
    description: { limit: 'projectDescription', files: PROJECT_WRITERS },
    goals: { limit: 'projectGoals', files: PROJECT_WRITERS },
    repoUrl: { limit: 'projectUrl', files: PROJECT_WRITERS },
    demoUrl: { limit: 'projectUrl', files: PROJECT_WRITERS },
    boardUrl: { limit: 'projectUrl', files: PROJECT_WRITERS },
  },
  Kudo: {
    id: ID,
    relationId: ID,
    senderId: ID,
    recipientId: ID,
    reason: { limit: 'kudoReason', files: ['src/app/api/kudos/route.ts', 'src/components/KudosPanel.tsx'] },
    presetKey: ENUMERATED,
  },
  Goal: {
    id: ID,
    relationId: ID,
    title: { limit: 'goalTitle', files: GOAL_WRITERS },
    description: { limit: 'goalDescription', files: GOAL_WRITERS },
    createdById: ID,
    successCriteria: { limit: 'goalSuccessCriteria', files: GOAL_WRITERS },
    visibility: ENUMERATED,
    templateId: ID,
  },
  MeetingRequest: {
    id: ID,
    relationId: ID,
    requestedById: ID,
    topic: { limit: 'meetingTopic', files: ['src/lib/meetingRequestCreate.ts'] },
    counterOfMeetingId: ID,
  },
  Document: {
    id: ID,
    ownerId: ID,
    uploaderId: ID,
    requirementId: ID,
    filename: SERVER_SET,
    contentType: SERVER_SET,
    title: { limit: 'documentTitle', files: ['src/app/api/documents/route.ts'] },
    reviewStatus: SERVER_SET,
  },
  Webhook: {
    id: ID,
    orgId: ID,
    apiKeyId: ID,
    companyId: ID,
    sourceId: ID,
    url: {
      limit: 'webhookUrl',
      files: ['src/app/api/admin/webhooks/route.ts', 'src/app/api/v1/hooks/route.ts', 'src/app/api/company/integrations/webhooks/route.ts', 'src/app/api/source/integrations/webhooks/route.ts', 'src/app/admin/integrations/page.tsx', 'src/components/integrations/OwnerWebhooks.tsx'],
    },
    secret: SERVER_SET,
    previousSecret: SERVER_SET,
    source: SERVER_SET,
    disabledReason: SERVER_SET,
  },
  User: {
    // SSO directory sync (#1943): a short refusal code and a sha256 hex digest,
    // both computed by src/lib/ssoDirectorySync.ts; the code is sliced to 191.
    ssoSyncError: SERVER_SET,
    ssoPhotoUrlHash: SERVER_SET,
    deactivatedBy: {
      exempt:
        'written by the server only (#1966): "roster:<feedId>" (a cuid) by the roster-feed deprovisioning, or the acting admin\'s user id by /api/users/[id]. No request body supplies the value.',
    },
    id: ID,
    orgId: ID,
    companyId: ID,
    sourceId: ID,
    // The reporting line (#1781) — only ever a matched user id.
    managerId: ID,
    referredById: ID,
    externalId: ID,
    password: SERVER_SET,
    referralCode: SERVER_SET,
    icsFeedToken: SERVER_SET,
    twoFactorSecret: SERVER_SET,
    avatarUrl: SERVER_SET,
    cvUrl: { limit: 'cvUrl', files: ['src/app/api/profile/route.ts', 'src/components/ProfileForm.tsx', 'src/components/forms/OnboardingForm.tsx'] },
    email: { exempt: 'bounded by the address itself; every write path parses it as an e-mail first' },
    fullName: {
      limit: 'userFullName',
      files: [...PROFILE_WRITERS, ...MENTEE_WRITERS, ...ACCOUNT_WRITERS, 'src/lib/api/v1Candidates.ts', 'src/lib/csvImport.ts'],
    },
    phone: { limit: 'userPhone', files: [...PROFILE_WRITERS, ...MENTEE_WRITERS, 'src/lib/csvImport.ts'] },
    whatsapp: {
      limit: 'userPhone',
      files: [...PROFILE_WRITERS, 'src/app/api/mentor/mentees/route.ts', 'src/app/mentor/mentees/new/page.tsx'],
    },
    displayName: { exempt: 'capped by the profile schema well below the column' },
    country: ENUMERATED,
    timezone: ENUMERATED,
    preferredLanguage: ENUMERATED,
    theme: ENUMERATED,
    fontSize: ENUMERATED,
    density: ENUMERATED,
    accentColor: ENUMERATED,
    testimonialNameStyle: ENUMERATED,
    // Free text (the legacy referral field), not a fixed set.
    referralSource: { limit: 'profileShortText', files: ['src/app/api/profile/route.ts', 'src/app/api/mentor/mentees/route.ts'] },
    targetPosition: { exempt: 'capped by the profile schema well below the column' },
    city: { limit: 'profileShortText', files: [...PROFILE_WRITERS, ...MENTEE_WRITERS] },
    university: { limit: 'profileShortText', files: [...PROFILE_WRITERS, ...MENTEE_WRITERS] },
    department: { limit: 'profileShortText', files: [...PROFILE_WRITERS, ...MENTEE_WRITERS] },
    linkedinUrl: { limit: 'profileUrl', files: PROFILE_WRITERS },
    githubUrl: { limit: 'profileUrl', files: PROFILE_WRITERS },
    portfolioUrl: { limit: 'profileUrl', files: PROFILE_WRITERS },
    // The saved personal video room (#2007): the profile route is its only
    // writer, and the same cap keeps it inside Meeting.meetLink's column.
    personalMeetingUrl: { limit: 'profileUrl', files: ['src/app/api/profile/route.ts'] },
    bio: { limit: 'bio', files: PROFILE_WRITERS },
    interests: { exempt: '@db.Text, capped by the profile schema' },
    reEngageNote: { exempt: '@db.Text, written by an admin through its own route' },
    // The bench (#1778): the state is a whitelist, the actor an id, the reason
    // typed by an admin through the two bench routes.
    participantState: ENUMERATED,
    benchedById: ID,
    benchedReason: { limit: 'benchReason', files: ['src/app/api/admin/users/[id]/bench/route.ts', 'src/app/api/admin/users/bench/route.ts'] },
  },
  MentorApplication: {
    id: ID,
    orgId: ID,
    decidedById: ID,
    locale: ENUMERATED,
    fullName: { exempt: 'capped at 120 by the application schema' },
    email: { exempt: 'bounded by the address itself; parsed as an e-mail first' },
    phone: { exempt: 'capped at 191 by the application schema' },
    experience: { limit: 'mentorApplicationExperience', files: ['src/app/api/mentor-applications/route.ts'] },
    motivation: { limit: 'mentorApplicationMotivation', files: ['src/app/api/mentor-applications/route.ts'] },
    linkedinUrl: { limit: 'profileUrl', files: ['src/app/api/mentor-applications/route.ts'] },
    rejectReason: { exempt: '@db.Text, written by an admin decision route' },
    adminNote: { exempt: '@db.Text, written by an admin decision route' },
    screenedById: ID,
    interviewNotes: { limit: 'mentorScreeningInterviewNotes', files: ['src/app/api/mentor-applications/[id]/screening/route.ts'] },
    referenceName: { limit: 'mentorScreeningReference', files: ['src/app/api/mentor-applications/[id]/screening/route.ts'] },
    referenceContact: { limit: 'mentorScreeningReference', files: ['src/app/api/mentor-applications/[id]/screening/route.ts'] },
    referenceOutcome: { limit: 'mentorScreeningReferenceOutcome', files: ['src/app/api/mentor-applications/[id]/screening/route.ts'] },
  },
  MentorOffer: {
    id: ID,
    orgId: ID,
    mentorId: ID,
    menteeId: ID,
    message: { limit: 'mentorOfferMessage', files: ['src/app/api/mentor/offers/route.ts'] },
  },
  CompanyInquiry: {
    id: ID,
    orgId: ID,
    handledById: ID,
    convertedCompanyId: ID,
    locale: ENUMERATED,
    companyName: { exempt: 'capped at 160 by the public form schema' },
    contactName: { exempt: 'capped at 120 by the public form schema' },
    phone: { exempt: 'capped at 40 by the public form schema' },
    email: { limit: 'companyContactEmail', files: ['src/app/api/company-inquiry/route.ts'] },
    openRoles: { exempt: '@db.Text, capped at 300 by the public form schema' },
    message: { limit: 'publicContactMessage', files: ['src/app/api/company-inquiry/route.ts'] },
    note: { exempt: '@db.Text, written by an admin on the triage screen' },
    // The #2569 demo-form columns.
    marketplaces: { exempt: '@db.Text, capped at 300 by the public form schema' },
    consentTextVersion: SERVER_SET,
    marketingOptInTextVersion: SERVER_SET,
    receivedHost: { exempt: 'the request hostname, sliced to 191 by the route before it is written' },
    entryPath: { exempt: 'a path of PUBLIC_ROUTES or null, by publicEntryPath' },
    utmSource: { exempt: 'cleaned and capped at 150 (UTM_VALUE_MAX) by readInquiryAttribution' },
    utmMedium: { exempt: 'cleaned and capped at 150 (UTM_VALUE_MAX) by readInquiryAttribution' },
    utmCampaign: { exempt: 'cleaned and capped at 150 (UTM_VALUE_MAX) by readInquiryAttribution' },
    utmTerm: { exempt: 'cleaned and capped at 150 (UTM_VALUE_MAX) by readInquiryAttribution' },
    utmContent: { exempt: 'cleaned and capped at 150 (UTM_VALUE_MAX) by readInquiryAttribution' },
    referrer: { exempt: '@db.Text, origin + path capped at 500 (REFERRER_MAX) by readInquiryAttribution' },
  },
  // Where a tenant's audit trail is streamed to (#2012).
  AuditDrain: {
    id: ID,
    orgId: ID,
    cursorId: ID,
    secret: SERVER_SET,
    format: ENUMERATED,
    url: { exempt: '@db.Text, capped at 2000 (AUDIT_DRAIN_URL_MAX) by src/app/api/admin/audit-drains/route.ts' },
    lastError: { exempt: '@db.Text, written by the drain job through sanitizeError, never from a request' },
  },
  Organization: {
    // OPEN | RULES, checked by isEligibilityMode() before any write (#1945).
    eligibilityMode: ENUMERATED,
    // full | read_only | off, checked by isImpersonationPolicy() before any write (#1586).
    impersonationPolicy: ENUMERATED,
    id: ID,
    stripeCustomerId: ID,
    // Minted by the server for the DNS ownership proof (#1661/#1662), never typed.
    publicHostToken: SERVER_SET,
    archivedById: SERVER_SET,
    deletionRequestedById: SERVER_SET,
    name: { exempt: 'capped at 120 by the create schema and by planRename() (#1582); written by a super-admin only' },
    slug: { exempt: 'slugified and sliced to 60 (slugifyOrg) before it is written, on create and on rename (#1582)' },
    vertical: ENUMERATED,
    ssoProvider: ENUMERATED,
    brandName: { limit: 'orgBrandName', files: ORG_WRITERS },
    brandColor: { limit: 'orgBrandColor', files: ORG_WRITERS },
    supportEmail: { limit: 'orgSupportEmail', files: ORG_WRITERS },
    ssoIssuer: { limit: 'orgSsoIssuer', files: ORG_WRITERS },
    brandLogoUrl: { exempt: '@db.Text, capped at 2000 by the route' },
    ssoEntryPoint: { exempt: '@db.Text, capped at 2000 by the route' },
    ssoCertWarnFp: { exempt: 'a SHA-256 fingerprint (95 chars) the expiry job writes, never a person (#1933)' },
    ssoLogoutUrl: { exempt: '@db.Text, capped at 2000 by the route (#1952)' },
    ssoSpKey: SERVER_SET,
    ssoSpCert: SERVER_SET,
    ssoCertificate: { exempt: '@db.Text, capped at 20000 by the route' },
    // OpenID Connect (#1926): the route's caps equal the VarChar columns; the
    // secret is sealed by the server before it is stored, never typed into the column.
    ssoClientId: { exempt: 'VarChar(255), capped at 255 by the route (#1926)' },
    ssoScopes: { exempt: 'VarChar(255), capped at 255 by the route (#1926)' },
    ssoDiscoveryUrl: { exempt: '@db.Text, capped at 2000 by the route (#1926)' },
    ssoClientSecretEnc: SERVER_SET,
    billingEmail: { exempt: 'written by the billing flow, not typed into this form' },
    vatId: { exempt: 'written by the billing flow, not typed into this form' },
    billingCountry: ENUMERATED,
    publicHost: { exempt: 'written only by prisma/set-public-host.mjs, which accepts a bare hostname of at most 253 characters (normalizePublicHost); no request path writes it' },
    brandTileColor: { limit: 'orgBrandTileColor', files: ORG_WRITERS },
    brandAccent: { limit: 'orgBrandAccent', files: ORG_WRITERS },
    brandPalette: { limit: 'orgBrandPalette', files: ORG_WRITERS },
    // The tenant welcome page (#1664): the route's zod and the editor's maxLength.
    welcomeTitle: { limit: 'orgWelcomeTitle', files: [...ORG_WRITERS, 'src/app/admin/organizations/page.tsx'] },
    welcomeBody: { limit: 'orgWelcomeBody', files: [...ORG_WRITERS, 'src/app/admin/organizations/page.tsx'] },
    brandMarkVersion: { exempt: 'a 16-character hash written by src/lib/brandAssets.ts after an upload, never typed into a form' },
  },
  // An organization's generated brand icons (#2922): every column is set by the
  // renderer in src/lib/brandAssets.ts, none by a person.
  BrandAsset: {
    id: ID,
    orgId: ID,
    version: SERVER_SET,
    kind: ENUMERATED,
    contentType: SERVER_SET,
  },
  Meeting: {
    id: ID,
    relationId: ID,
    projectId: ID,
    conversationId: ID,
    title: { limit: 'meetingTopic', files: MEETING_WRITERS },
    timeZone: { exempt: 'an IANA zone name, capped at 80 by the routes' },
    // A pasted link is held to the column by checkPastedMeetingLink
    // (src/lib/meetingRoom.ts); PATCH writes the link directly, so it has its own cap.
    meetLink: { limit: 'profileUrl', files: ['src/lib/meetingRoom.ts', 'src/app/api/meetings/[id]/route.ts'] },
    rsvpToken: SERVER_SET,
    createdById: ID,
    remindedLeads: SERVER_SET,
    seriesId: ID,
    endedById: ID,
    cancelledById: ID,
    cancelReason: { exempt: '@db.Text, capped at 1000 by the route' },
    batchKey: SERVER_SET,
  },
  MeetingSeries: {
    id: ID,
    projectId: ID,
    relationId: ID,
    createdById: ID,
    title: {
      limit: 'meetingTopic',
      files: [
        'src/app/api/meeting-series/route.ts',
        'src/components/meeting/RelationRecurringMeeting.tsx',
        'src/components/project/ProjectWeeklyMeeting.tsx',
      ],
    },
    timeOfDay: { exempt: 'HH:MM, held to that shape by the route' },
    timeZone: { exempt: 'an IANA zone name, capped at 64 by the route' },
    fixedLink: { limit: 'profileUrl', files: ['src/lib/meetingRoom.ts'] },
  },
  Offer: {
    id: ID,
    orgId: ID,
    relationId: ID,
    requisitionId: ID,
    companyId: ID,
    createdById: ID,
    decidedById: ID,
    status: ENUMERATED,
    position: {
      limit: 'offerPosition',
      files: ['src/app/api/offers/route.ts', 'src/app/api/offers/[id]/route.ts', 'src/components/OfferWizardModal.tsx'],
    },
    compensationNote: { exempt: '@db.Text, capped at 2000 by the routes' },
    currency: { exempt: 'VarChar(3), exactly three letters (src/lib/compensationInput.ts)' },
    basePeriod: { exempt: 'VarChar(10), capped at 10 (src/lib/compensationInput.ts)' },
    equityNote: { exempt: 'VarChar(500), capped by EQUITY_NOTE_MAX (src/lib/compensation.ts)' },
    contractType: { exempt: 'VarChar(20), capped at 20 (src/lib/compensationInput.ts)' },
    declineReasonCode: ENUMERATED,
    declineNote: { exempt: '@db.Text, capped at 1000 by the route' },
    letterSnapshot: SERVER_SET,
    letterLocale: SERVER_SET,
    acceptedIp: { exempt: 'VarChar(64), cut to 64 by the route' },
    acceptedUserAgent: { exempt: 'VarChar(512), cut to 512 by the route' },
  },
  InvitationToken: {
    id: ID,
    token: SERVER_SET,
    email: {
      limit: 'invitationEmail',
      files: ['src/lib/bulkInvite.ts', 'src/app/api/invite/route.ts', 'src/app/api/admin/organizations/[id]/invite-admin/route.ts'],
    },
    label: {
      limit: 'invitationLabel',
      files: [
        'src/lib/bulkInvite.ts',
        'src/app/api/invite/route.ts',
        'src/app/api/admin/organizations/[id]/invite-admin/route.ts',
        'src/app/api/admin/company-inquiries/[id]/convert/route.ts',
        'src/components/admin/ConvertInquiryModal.tsx',
      ],
    },
    locale: ENUMERATED,
    orgId: ID,
    invitedById: ID,
    mentorId: ID,
    menteeId: ID,
    companyId: ID,
    companySeatRole: ENUMERATED,
    partnerId: ID,
    projectId: ID,
  },
  UserConsent: {
    id: ID,
    userId: ID,
    version: {
      limit: 'privacyVersion',
      files: ['src/app/api/register/route.ts', 'src/app/api/public/signup/org/route.ts', 'src/app/api/auth/social/consent/route.ts'],
    },
  },
  Message: {
    id: ID,
    conversationId: ID,
    relationId: ID,
    senderId: ID,
    body: { exempt: '@db.Text, capped at 5000 by the message routes and at 20 000 by /api/inbound-email; the IMAP bridge passes a mail\'s text on uncapped' },
    inboundMessageId: { limit: 'inboundMessageId', files: ['src/lib/inboundMessageKey.ts'] },
  },
};
