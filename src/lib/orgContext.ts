// Request-scoped tenant (org) context + central enforcement for multi-tenancy
// (#543).
//
// The primitives in `orgScope.ts` are explicit and opt-in — a caller must
// remember to wrap each `where` with `orgScoped()`. That is easy to forget, and
// the acceptance criterion for #543 is that *every* tenant-scoped query is
// isolated. This module closes that gap:
//
//   1. It carries the current request's orgId in an AsyncLocalStorage.
//   2. It installs ONE Prisma middleware that auto-scopes every query on a
//      tenant-anchored model to that orgId — the "can't forget the filter"
//      guarantee behind the guarded MT_ENFORCE_ISOLATION rollout.
//
// It stays completely dormant unless `MT_ENFORCE_ISOLATION=true`: `runWithOrg`
// is a plain passthrough when enforcement is off, no context is established, and
// the middleware early-returns — so single-tenant production pays nothing and
// behaves exactly as before.
//
// This is SERVER-ONLY (it imports node:async_hooks). It must never enter a
// client bundle, which is why the enforcement lives here rather than in the
// widely-imported prisma.ts. Only server route handlers call withTenantScope().

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Session } from 'next-auth';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { isIsolationEnforced, resolveOrgId } from './orgScope';
import { registerTenantAmbient } from './tenantAmbient';

const ORG_STORE = Symbol.for('internship.orgContext.storage');
const API_KEY_STORE = Symbol.for('internship.orgContext.apiKeyStorage');

// The value carried per request: the tenant id to scope to (or null when the
// request has no resolvable org — e.g. an unauthenticated/public route).
//
// ONE store per process, kept on `globalThis` (#1568). The middleware below is
// installed once per process (its flag lives on `globalThis`) and reads the org
// from the store of the module instance that installed it. When the bundler
// evaluates this file more than once — Next compiles route entries separately
// and dev reloads modules — a route bound its org in ITS instance's store while
// the middleware read another, saw no org and scoped nothing: the leak matrix
// caught `GET /api/interview-panels` returning every tenant's panels with the
// flag on (`WHERE 1=1`). A shared store makes every instance bind and read the
// same context, the way `src/lib/prisma.ts` shares its client.
const globalForOrgContext = globalThis as unknown as {
  [ORG_STORE]?: AsyncLocalStorage<{ orgId: string | null }>;
  [API_KEY_STORE]?: AsyncLocalStorage<{ orgId: string | null }>;
};
const storage = (globalForOrgContext[ORG_STORE] ??= new AsyncLocalStorage<{ orgId: string | null }>());

// The orgId bound to the current async context, or undefined when there is none.
// `undefined` means "no context — do not scope"; an explicit `null` means
// "context present but no org".
export function currentOrgId(): string | null | undefined {
  return storage.getStore()?.orgId;
}

// ── Central enforcement middleware ───────────────────────────────────────────
//
// THE RULE (CLAUDE.md, docs/tenant-isolation.md): **any model that holds tenant
// data needs an `orgId` column AND an entry in this set.** One without the other
// is worse than neither — the middleware ignores an unregistered model in
// silence (see the early-return below), so a row carrying an `orgId` nobody
// registered *looks* scoped for ever while it is protected only by whatever
// `where` clause the last developer remembered to write. `npm run
// check:tenant-models` (scripts/check-tenant-models.mjs) compares this set
// against the schema in both directions on every PR, so the rule is enforced
// rather than remembered.
//
// Registering a model changes WRITES as well as reads: `create`/`createMany`/
// `upsert` get `orgId` filled in from the bound context when the caller left it
// `undefined` (see :106-125). Sessionless paths — registration, invite
// acceptance, the public company-inquiry form, crons, deploy backfills — bind no
// context at all, so nothing is injected there and every such create must keep
// passing its own `orgId`. That is deliberate, not an oversight; the call sites
// say so where they are.
//
// Child records (InteractionLog, Message, Goal, …) are reached through these
// scoped parents and stay out.
const TENANT_MODELS: ReadonlySet<Prisma.ModelName> = new Set([
  'User',
  // IdP role mapping rules (#1940) — one tenant's SSO config, never another's.
  'SsoClaimMapping',
  'SsoAttributeMapping',
  'ProgramEligibilityRule',
  // An SSO request in flight (#1929): sessionless writers (login route,
  // callback) pass their own orgId.
  'SsoAuthRequest',
  'Source',
  'Company',
  'Project',
  'Cohort',
  'MentorshipRelation',
  'MentorApplication',
  // Mentor Offers (#1809); created with the mentor's orgId, the sweep passes none.
  'MentorOffer',
  'DocumentRequirement',
  // A document's review chain (#1859); the sweep and the token route bind no context and pass orgId.
  'DocumentReview',
  'WeeklyReport',
  // Org-defined segmentation attributes and their values (#1920).
  'OrgAttribute',
  'UserAttributeValue',
  'CompanyAttributeValue',
  // Pairs an admin ruled out as duplicates (#4331).
  'DuplicateDismissal',
  // Company → candidate message requests (#1840).
  'CandidateOutreach',
  // A COMPANY user's seat and role at its company (#1870).
  'CompanyMembership',
  // Scheduled report delivery (#1905).
  'ReportSubscription',
  'ReportSubscriptionSend',
  // Relationship-health snapshots (#1901).
  'RelationHealthSnapshot',
  // Surveys (#1879). SurveyQuestion and SurveyAnswer are reached only
  // through a scoped parent and are deliberately not listed (schema comment).
  'Survey',
  'SurveyInvitation',
  'SurveyResponse',
  // Survey campaigns (#1887). SurveyCampaignSend is reached only through its
  // campaign and is deliberately not listed.
  'SurveyCampaign',
  // Post-meeting ratings (#1896).
  'MeetingFeedback',
  // Saved filter presets on admin lists (#1900).
  'SavedView',
  // What an AI call produced (#2044).
  'AiArtifact',
  // Per-task AI switches and quota overrides (#2032): one tenant's policy, never another's.
  'AiFeatureSetting',
  // Who attended a meeting (#2014).
  'MeetingAttendance',
  // INTERIM/FINAL due dates and reminders (#1891).
  'EvaluationDue',
  'Requisition',
  'RequisitionFit',
  'InterviewRequest',
  // One person considered for one role (#1828). ApplicationEvent is reached only
  // through its application and is deliberately not listed (schema comment).
  'Application',
  'MessageTemplate',
  // Guided-conversation library (#1841). SessionAgenda and both item models
  // are reached only through a scoped parent and are deliberately not listed
  // (schema comment).
  'AgendaTemplate',
  // The mentoring agreement text (#1790). Its acceptances are reached through
  // the relation, like StatusChange — deliberately unregistered.
  'MentoringAgreement',
  // Admin-defined forms (#1800). FormField is reached through its definition
  // and carries no orgId — deliberately unregistered, like SurveyQuestion.
  'FormDefinition',
  'FormResponse',
  // Program journey steps (#1852). ProgramStepRun is reached through its step
  // and carries no orgId of its own — deliberately unregistered.
  'ProgramStep',
  // Group sessions / office hours (#1856). EventRegistration is reached through
  // its event and carries no orgId of its own — deliberately unregistered.
  'ProgramEvent',
  // Brute-force lockouts (#1541). Rows are written by the sign-in path, which
  // runs outside any tenant scope (there is no session yet) and stamps orgId
  // itself; listing this here is what keeps one tenant's admin from seeing or
  // clearing another tenant's lockouts.
  'AccountLockout',
  // Programmatic credentials are tenant property too (#1466): a key minted in
  // one org must never be listed by — or authenticate into — another.
  'ApiKey',
  // Per-key request counts (#2010) — the key's tenant owns its usage.
  'ApiKeyUsage',
  // Idempotency keys of /api/v1 writes (#1994) — the key's tenant owns them.
  'ApiIdempotencyKey',
  // Queued /api/v1 bulk imports (#3015) — one tenant's submitted rows and report.
  'ApiImport',
  // Async /api/v1 exports (#3002) — a snapshot of one tenant's data.
  'ApiExport',
  // A mentee's practice interview transcript (#2051).
  'PracticeSession',
  // Safeguarding flags (#2056) — one org's review queue; stamped with the
  // sender's org at write time.
  'SafeguardingFlag',
  'MatchFeedback',
  // Matching rule sets and their rules (#1781) — one org's weights.
  'MatchRuleSet',
  'MatchRule',
  // The per-pairing audit record (#1789).
  'MatchDecision',
  // Bulk matching rounds and their proposals (#1793) — both scoped on their own.
  'MatchRound',
  'MatchProposal',
  // A person's cached profile themes for the semantic match rule (#2038).
  'ProfileDigest',
  // Queued background work (#1674). A job's payload belongs to whichever tenant
  // enqueued it, so the row carries orgId and is listed here. The operational
  // readers — /api/health's counters and the daily dead-letter alert — run
  // outside any request scope, where the middleware does not engage, so they
  // still see the whole queue.
  'Job',
  // Product settings (#1553). Registered so that any code touching
  // `prisma.setting` directly can only ever see its own tenant's rows. The
  // settings readers/writers in src/lib/settings.ts deliberately opt OUT (they
  // run inside `runWithOrg(null, …)`), because the org → GLOBAL (orgId = NULL)
  // → code-default fallback chain needs to read a row this filter would hide;
  // they compute the org themselves from the bound context instead.
  'Setting',
  // Settings history (#1623): the org's own change rows. Readers pass the org
  // explicitly (the history route derives it from the session).
  'SettingChange',
  // AI metering (#537). The monthly quota is per org (`aiMonthlyQuota` is a
  // tenant setting), so the usage it is counted against must be too — an
  // unscoped count let one tenant's calls exhaust another's budget.
  'AiUsage',
  // Programme economics (#1892). What a tenant spends and what a placement was
  // worth is among the most commercially sensitive data in the product — one
  // org must never be able to read, let alone edit, another's cost lines or
  // fee figures. Both carry a REQUIRED orgId, so unlike the phase-1 models
  // there is no null-org fallback row to reason about.
  'ProgramCost',
  'Placement',
  // The commercial spine (#1731). What a tenant pays for, and every feature
  // granted to it outside its plan. Both carry a REQUIRED orgId. Reading
  // another tenant's subscription would leak its plan, its trial and its
  // discount; writing one would change what somebody else is billed — so
  // these are registered from the moment the tables exist, before anything
  // reads them.
  'Subscription',
  'OrgEntitlement',
  // What a tenant used, per calendar month (#1750). The numbers an invoice is
  // built from — one org reading another's usage is a commercial leak, and one
  // org *writing* it would be a billing dispute. REQUIRED orgId, so there is no
  // null-org fallback row here either. The nightly rollup runs outside any
  // request scope, where the middleware does not engage, so it still sees every
  // tenant.
  'UsageRollup',
  // A tenant's request to change its plan (#1743): one org reading another's
  // would leak its plan, pair count and reasons. REQUIRED orgId. The operator
  // queue reads across the orgs of its world outside any tenant scope, with
  // an explicit world filter (src/app/api/admin/plan-requests).
  'PlanChangeRequest',
  // Daily product usage per account (#2446). Commercially sensitive in the same
  // way UsageRollup is — one tenant reading another's merchant volumes is a
  // leak, and writing them would corrupt the churn signal the vertical sells
  // itself on. Nullable orgId (it mirrors Company's), so registration is what
  // scopes every reader; the nightly sync (#2447) has no session and therefore
  // binds its own org with `runWithOrg(feed.orgId, …)` before it writes, the
  // same way src/lib/rosterIngestStore.ts does — registering a model changes
  // its WRITES too, and a sessionless create outside a bound context would land
  // with a null org.
  'CompanyUsage',
  // May we write to this account, and can we prove it (#2577)? One tenant
  // reading another's permission book learns its customer list; writing one
  // would forge a consent record. Nullable orgId (it mirrors Company's). The
  // writers that have no session — the DOI click, a form request placed by the
  // default owner, the import — pass `orgId` themselves
  // (src/lib/contactPermission.ts), because registration fills orgId in only
  // from a BOUND context.
  'ContactPermission',
  // An account's address book (#2442). Every writer is src/lib/companyContacts.ts,
  // which passes the company's own orgId; the erasure match is tenant-scoped
  // by hand (src/lib/companyContactErasure.ts).
  'CompanyContact',
  // An account's own notes and contacts (#4162). The one writer,
  // src/lib/accountNotes.ts, passes the company's own orgId.
  'AccountNote',
  // The administration's notes about a person. The one writer,
  // POST /api/admin/people/[id]/notes, passes the person's own orgId.
  'PersonNote',
  // Machine-source events (#2450): the idempotency claim is per org. The only
  // writer (src/lib/accountEventIngest.ts) runs under an API key's bound org and
  // passes `orgId` itself.
  'IntegrationEvent',
  // The machine sources a tenant registered (#2914). Which upstream systems feed
  // a tenant is that tenant's business, and a slug must resolve only inside the
  // key's own org. The only reader (src/lib/integrationSources.ts) runs under
  // the key's bound org and filters by `orgId` itself; the writers are the
  // operator CLI (prisma/register-integration-source.mjs) and the demo seed,
  // both sessionless, both passing it.
  'IntegrationSource',
  // A tenant's pull connector to a third-party marketing platform (Klaviyo,
  // docs/integrations/klaviyo.md) and the provider-profile ↔ account links it
  // keeps. A sealed API key and one tenant's prospect list. Every writer is
  // src/lib/klaviyoSync.ts: the admin routes run under the session's org, the
  // scheduled sync has no session and passes `orgId` explicitly on every write.
  'ExternalConnection',
  'ExternalProfileLink',
  // The same connector's other resources — the per-resource cursor, the
  // provider's lists/segments and their members, metrics, events, campaigns
  // (+ messages, statistics) and flows. One tenant's marketing data; the only
  // writer is src/lib/klaviyoResources.ts (scheduled, sessionless, `orgId`
  // passed on every write) plus the erasure purge in externalProfileErasure.ts.
  'ExternalSyncState',
  'ExternalAudience',
  'ExternalAudienceMember',
  'ExternalMetric',
  'ExternalEvent',
  'ExternalCampaign',
  'ExternalCampaignMessage',
  'ExternalCampaignStat',
  'ExternalFlow',
  // Postal campaigns, their recipients and the objection block list (#2697).
  // A campaign names the accounts it wrote to — one tenant's prospect list —
  // and the block list must answer "blocked?" only for the tenant that was
  // objected to. Every writer passes `orgId` itself (src/lib/postCampaign.ts).
  'PostCampaign',
  'PostCampaignRecipient',
  'ContactSuppression',
  // An account's sales channels (#2408): which marketplaces a tenant's
  // merchants sell on is that tenant's market intelligence. The import passes
  // `orgId` itself (sessionless CLI).
  'CompanyChannel',
  // The notification delivery ledger (#1710). One row per (recipient, event,
  // channel) — who was told what, and why they were not. It is written by the
  // router from whatever context the caller happens to be in (a request, a
  // cron), and stamps `orgId` from the recipient's own User row rather than
  // relying on the middleware, so the row is right either way; the registration
  // is what keeps every *reader* of the ledger scoped to its own tenant.
  'NotificationDelivery',
  // The scheduled roster feed (#1965). A feed carries a tenant's HR export and
  // its runs carry, row by row, who is in that tenant's roster — so all three
  // are tenant property. Registered rather than exempt even though the ingest
  // binds its own org explicitly with `runWithOrg(feed.orgId, …)` (a cron job
  // has no session to resolve one from): the explicit binding is what makes the
  // *background* run scoped, and the registration is what keeps every other
  // reader — an admin screen listing runs, a support query — inside its own
  // tenant.
  'RosterFeed',
  'RosterRun',
  'RosterRowResult',
  // ── The eight late registrations (#1559) ──────────────────────────────────
  // These carried `orgId` from the day they were added but were never listed
  // here, so for months they were "protected" by hand-written filters only.
  // Registered together, with every create path audited — the audit table lives
  // in docs/tenant-isolation.md § The eight late registrations.
  //
  // The org's label vocabulary, its pipeline shape and its service levels: what
  // a tenant calls its stages and how long a candidate may wait there is its own
  // configuration. All three have a REQUIRED orgId and a per-org natural key —
  // `@@unique` on orgId + name, orgId + key, orgId + stageKey — so a lookup by
  // that key alone resolves to whichever row the database happened to return
  // unless something narrows it by tenant. This is what narrows it.
  'Tag',
  // The canonical skill vocabulary (#1815): same shape and reasoning as Tag —
  // REQUIRED orgId and a per-org natural key (orgId + key). UserSkill and
  // RequisitionSkill carry no orgId and are deliberately not listed: like
  // UserTag they are reached only through a scoped parent (User / Requisition
  // on one side, Skill on the other).
  'Skill',
  'SkillAlias',
  'SkillEdge',
  // The backfill's review queue (#1819): one org's unresolved terms.
  'UnmappedSkillTerm',
  'StageSla',
  // One passed stage deadline and how far its escalation ladder climbed (#1722).
  'SlaBreach',
  // An org's (later a programme's) wording of a notification event (#1718).
  'NotificationTemplate',
  'PipelineStage',
  // The per-tenant competency framework (#822) — the questions a tenant decided
  // to score people on. REQUIRED orgId, so every create passes one explicitly.
  'EvaluationTemplate',
  // Who is being interviewed by whom (#824). Nullable orgId: the create stamps
  // the subject's own org, falling back to the caller's.
  'InterviewPanel',
  // A candidate's compensation note (#809) — among the most sensitive rows in
  // the product. The create inherits `orgId` from the MentorshipRelation it
  // hangs off, which is itself scoped, so the offer can only ever land in the
  // caller's tenant. The expiry cron (src/lib/offerNotify.ts) runs outside any
  // request, where no context is bound and the sweep therefore still sees every
  // tenant's due offers — which is what a platform-wide sweep must do.
  'Offer',
  // The org's offer letter template per locale (#1857). REQUIRED orgId; the
  // one writer (PUT /api/admin/offer-templates) passes the session's org.
  'OfferTemplate',
  // A live registration link with a role attached (#1272). Its consumption
  // paths are unauthenticated and bind NO org on purpose: /api/register and
  // /api/invite/opened look a row up BY TOKEN, which is the only thing the
  // invitee has. With no context the middleware does not scope, so those keep
  // working — do not "fix" them by wrapping them in a tenant scope, or an
  // invitation would become unusable to the very person it was sent to.
  'InvitationToken',
  // The fan-out surfaces (#2357). A webhook, an announcement and a newsletter
  // each belong to the tenant that created them, and each is READ by a
  // dispatcher — the webhook fan-out, the newsletter cron — that runs outside
  // any request scope. Registration scopes every admin-facing reader to its own
  // tenant; the dispatchers stamp/scope orgId explicitly (they have the row's
  // own orgId), the same pattern the roster feeds and the notification ledger
  // use. Without this a MARKETING tenant's `pipeline.stage_change` fires an
  // INTERNSHIP tenant's endpoint, and one global newsletter cadence reaches
  // both tenants' members.
  'Webhook',
  // The domain-event record (#1691): one tenant's history of what happened.
  // The outbox relay (#1680) and the retention sweep read it with no session,
  // so once MT_ENFORCE_ISOLATION is on they must pass `orgId` themselves or
  // run in an explicit context — otherwise they silently see zero rows.
  'DomainEvent',
  // The webhook delivery log (#1695): one tenant's attempts against its own
  // endpoints. The delivery job runs with no session and stamps `orgId` from
  // the hook; the admin readers scope by the caller's org explicitly.
  'WebhookDelivery',
  // Stage automation (#1703): a tenant's rules and their run log. The evaluator
  // runs in the worker with no session and passes orgId itself.
  'AutomationRule',
  // Business-day SLA holiday calendars (#1638); Holiday rows are reached through them.
  'HolidayCalendar',
  'AutomationRun',
  // Admin-authored nudges (#1684) and what they sent. The evaluator and the
  // send job run in the worker with no session and pass orgId themselves.
  'NudgeRule',
  'NudgeSend',
  'Announcement',
  // An e-mail to mentees planned for later. The job that sends it has no session and reads by id.
  'PlannedEmail',
  'Newsletter',
  // The audit trail and where it is streamed to (#2012). AuditLog gained a
  // nullable orgId so a tenant's SIEM drain can select its own rows and
  // nothing else; the request-scoped writers get it stamped here, the two
  // sessionless ones (the offer expiry sweep, the impersonation STOP) pass it
  // themselves, and the drain job reads with an explicit `orgId` because it
  // runs outside any request scope. AuditDrain has a REQUIRED orgId: a
  // receiver belongs to exactly one tenant.
  'AuditLog',
  'AuditDrain',
  // Delegated admin scope (#1567): which programmes / companies a
  // PROGRAM_ADMIN reaches. One tenant's delegation, never another's.
  'AdminScopeGrant',
  // The public /for-companies enquiry (#1104). The form has no session and no
  // host→org resolution exists yet, so the submit stamps the default org
  // itself (the same one registration uses) rather than leaving NULL — a
  // NULL-org row would be invisible to the wrapped admin triage list the
  // moment this registration takes effect.
  'Subscriber',
  'CompanyInquiry',
  // 2FA recovery codes (#1542). A credential belonging to one tenant's user:
  // another tenant must never be able to list, count or clear them. Registered
  // even though both writers stamp `orgId` from the owning User row themselves
  // (the sign-in consume runs before there is any session to resolve a scope
  // from) — the explicit stamp is what makes those two paths correct, and the
  // registration is what keeps every later reader inside its own tenant.
  'TwoFactorRecoveryCode',
  // The audit trail (cross-world isolation). Who signed in from which IP and
  // what they touched is tenant property: a MARKETING admin's activity feed
  // listed every INTERNSHIP login. Every writer goes through logActivity()
  // (src/lib/activity.ts), which stamps `orgId` itself — explicit, else the
  // actor's org, else the target user's — because most entries are written
  // with NO bound context (sign-in callbacks, crons). Only when none of those
  // resolves is `orgId` left undefined, so the middleware can fill it from a
  // bound scope. The one direct create (the 2FA reset transaction) stamps the
  // target user's org too. System rows with no actor stay NULL and read as
  // the default org's; the platform-level readers (retention health) run
  // outside any scope and still see them.
  'ActivityLog',
  // Telemetry (#1556). A page view is the viewer's (the beacon stamps the
  // session's org); a mail-ledger row is the RECIPIENT's — every EmailLog writer
  // in src/services/emailService.ts and src/lib/mailQueueAdmin.ts passes it
  // explicitly, null included, so a request scope never stamps the sender's org
  // on another tenant's mail. The deployment-wide readers (the relay health,
  // the operator queue, the super-admin mail view) run outside any scope; the
  // erasure, which runs inside one, deletes by address with runUnscoped.
  'PageView',
  'EmailLog',
  // The goal-template pool (cross-world isolation). The shared half
  // (`projectId: null`) used to be one global pool offered to every tenant.
  // Every create stamps `orgId` explicitly — the admin pool from the session,
  // a project's own templates from the project — and the deploy-time starter
  // seeder (prisma/seed-goal-templates.mjs, no context) stamps the default org.
  'ProjectTaskTemplate',
  // Trial reminder claims (#2414, story #2392). One row per (funnel record,
  // threshold) already handled. It is written by a sessionless cron, which
  // stamps `orgId` from the relation it hangs off — the same pattern the
  // notification ledger and the roster feeds use; the registration is what
  // keeps every LATER reader (an admin screen, a support query, the retention
  // sweep's own counting) inside one tenant. Without it a per-org report of
  // "who did we warn about an expiring trial?" would answer across tenants.
  'TrialReminder',
  // An automated mail an org holds for approval (#2960): a sealed copy of a
  // mail to one of ITS leads or customers. The hold runs inside crons and
  // sessionless routes, so src/lib/outboundDrafts.ts (the one writer) always
  // stamps the recipient org explicitly and reads outside the auto-filter with
  // its own `orgId` in every WHERE; the registration keeps every other reader
  // inside one tenant.
  'OutboundDraft',
  // In-app bug / feedback reports (#3130): a screenshot of one tenant's screen
  // must never reach another tenant's support inbox. POST /api/support/reports
  // stamps the reporter's org explicitly; its files are reached through it.
  'SupportReport',
  // The chat apps (#1934): an installed Slack/Teams workspace, who in it is
  // which of our users, and what was delivered there. One tenant's bot token
  // and member list must never be reachable from another; every writer (the
  // install callback, the identity link, the chat adapter in crons) stamps the
  // org explicitly, because none of them runs inside a request's org scope.
  'ChatWorkspace',
  'ChatIdentity',
  'ChatDelivery',
  // A funnel record's estimated monthly value (#2422). Commercial data, like
  // Placement next door: one tenant must never read or sum another's pipeline
  // value. Every writer — the owner/ADMIN edit route, the marketing import and
  // the mentor transfer — stamps the relation's own orgId explicitly, so the
  // sessionless import run is right without a bound context; the registration
  // keeps every reader (the monthly series on /admin/analytics) in its tenant.
  'RelationValue',
  // An organization's generated brand icons (#2922). Written only by
  // src/lib/brandAssets.ts, which binds the TARGET org (runWithOrg) and stamps
  // `orgId` on every row itself. The one sessionless reader — the public
  // /brand/<version>/<file> route — runs with no bound context, which the
  // middleware treats as "do not scope", and finds a row by (version, kind)
  // alone: the version is a hash and names no tenant. Registered so any later
  // reader (an admin listing, a cleanup) stays inside its own tenant.
  'BrandAsset',
  // The affiliate module (docs/affiliate-module.md, #3114): a partner programme's
  // partners, customers, payments, commissions and payouts are one tenant's
  // commercial data. The one writer (src/lib/affiliatePaymentWriter.ts) passes
  // orgId on every create and in every WHERE, so it is right without a bound
  // context too (an API import, a migration script).
  'AffiliateProgramSettings',
  'AffiliateLandingAsset',
  'AffiliatePartner',
  // Partner term periods (#4075): written by the admin route and the migration, both with orgId.
  'AffiliatePartnerTerms',
  'AffiliateCustomer',
  'AffiliatePayment',
  'AffiliateCommission',
  'AffiliatePayout',
  // Refunds and what a partner owes for them (#3475): written by the refund writer and the payout, both with orgId.
  'AffiliateRefund',
  'AffiliateClawback',
  'AffiliateClawbackSettlement',
  'AffiliateRepaymentRequest',
  'AffiliateRepayment',
  'AffiliateContractAcceptance',
  // Partner applications (#3361): written by the sessionless public form, which
  // passes the host-resolved orgId itself; read by that org's admins only.
  'AffiliateApplication',
  // Per-partner daily link clicks (#3541): written by the sessionless /r/<code>
  // route, which passes the host-resolved orgId itself; counters only.
  'AffiliateClickDaily',
  // The same clicks per campaign tag (#3545); written by the same route the same way.
  'AffiliateClickCampaignDaily',
]);

// Actions whose `where` selects rows to read or mutate — inject orgId there.
// findUnique/update/delete accept extra non-unique filters in Prisma 5
// (extendedWhereUnique), so adding orgId narrows them safely.
const WHERE_ACTIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
]);

function mergeOrgWhere(where: unknown, orgId: string): Record<string, unknown> {
  return where && typeof where === 'object'
    ? { ...(where as Record<string, unknown>), orgId }
    : { orgId };
}

const globalForPrisma = globalThis as unknown as {
  tenantMiddlewareInstalled?: boolean;
  apiKeyOrgGuardInstalled?: boolean;
};

// Register the auto-scoping middleware exactly once on the prisma singleton.
// Called lazily from runWithOrg (only when enforcement is on), so the middleware
// exists before any scoped query runs. Idempotent across dev hot-reloads.
function ensureTenantMiddleware(): void {
  if (globalForPrisma.tenantMiddlewareInstalled) return;
  globalForPrisma.tenantMiddlewareInstalled = true;

  prisma.$use(async (params, next) => {
    if (!isIsolationEnforced()) return next(params);
    const orgId = currentOrgId();
    // No bound context (undefined) or no org (null) → do not scope. Until a
    // route opts in via withTenantScope it is simply unenforced, never leaking
    // more than the single-tenant app already does.
    if (!orgId) return next(params);
    if (!params.model || !TENANT_MODELS.has(params.model)) return next(params);

    const action = params.action as string;
    const args = (params.args ?? {}) as Record<string, unknown>;

    if (WHERE_ACTIONS.has(action)) {
      args.where = mergeOrgWhere(args.where, orgId);
    } else if (action === 'create') {
      const data = (args.data ?? {}) as Record<string, unknown>;
      if (data.orgId === undefined) data.orgId = orgId;
      args.data = data;
    } else if (action === 'createMany') {
      const data = args.data;
      if (Array.isArray(data)) {
        args.data = data.map((row) => {
          const r = (row ?? {}) as Record<string, unknown>;
          if (r.orgId === undefined) r.orgId = orgId;
          return r;
        });
      }
    } else if (action === 'upsert') {
      args.where = mergeOrgWhere(args.where, orgId);
      const create = (args.create ?? {}) as Record<string, unknown>;
      if (create.orgId === undefined) create.orgId = orgId;
      args.create = create;
    }

    params.args = args;
    return next(params);
  });
}

// Run `fn` with the given org bound as the current tenant context, so every
// Prisma query inside is auto-scoped. When enforcement is off no query is
// scoped — the middleware is neither installed nor active — but the org is
// still BOUND (#2628): `currentOrgId()` is how `src/lib/settings.ts` knows whose
// settings a request reads and writes, and with the context missing every
// tenant admin's settings form read and wrote the global row every tenant
// inherits. The only other reader is the logger's `orgId` field.
export function runWithOrg<T>(orgId: string | null, fn: () => T): T {
  if (isIsolationEnforced()) ensureTenantMiddleware();
  return storage.run({ orgId }, () => {
    const result = fn();
    // Prisma's query promises are LAZY: the request — and therefore the
    // middleware above — only fires on the first .then() subscription. When a
    // caller writes `runWithOrg(org, () => prisma.x.findMany())` and awaits
    // OUTSIDE, that subscription would happen outside this context and the
    // middleware would silently skip scoping (#958). Subscribing here forces
    // any lazy thenable to start inside the bound context.
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      return new Promise((resolve, reject) => {
        (result as unknown as PromiseLike<unknown>).then(resolve, reject);
      }) as T;
    }
    return result;
  });
}

// ── API-key requests (#1546) ────────────────────────────────────────────────
// A request authenticated by an API key carries no session, so `resolveOrgId`
// has nothing to read and `currentOrgId()` stays `undefined` — which is exactly
// the state the middleware above treats as "no context, do not scope". That is
// how `/api/v1/candidates` came to read every organisation's mentees while
// looking perfectly ordinary: nothing was missing from the query, the tenant
// context simply never existed.
//
// These three helpers make that absence loud. They are deliberately INDEPENDENT
// of `MT_ENFORCE_ISOLATION`: the flag being off is precisely when a missing
// tenant context is silent, so the guard must not be off with it.
const apiKeyRequestStorage = (globalForOrgContext[API_KEY_STORE] ??= new AsyncLocalStorage<{ orgId: string | null }>());

// Mark the current async context as "serving an API-key-authenticated request,
// org not yet resolved". `withApiKey()` (src/lib/apiKey.ts) enters this BEFORE
// looking the key up, so everything the request does afterwards is inside it.
export function runAsApiKeyRequest<T>(fn: () => Promise<T>): Promise<T> {
  ensureApiKeyOrgGuard();
  return apiKeyRequestStorage.run({ orgId: null }, fn);
}

// Bind the key's organisation for the rest of the request: the marker records
// it (so the dev guard below stops firing) and `runWithOrg` gives the Prisma
// middleware the same tenant context a session-authenticated route has.
export function runWithApiKeyOrg<T>(orgId: string, fn: () => T): T {
  const store = apiKeyRequestStorage.getStore();
  if (!store) assertApiKeyRequestContext('runWithApiKeyOrg');
  else store.orgId = orgId;
  return runWithOrg(orgId, fn);
}

// A platform-level WRITE from inside an API-key request — the rate limiter's
// breach row (#864), which belongs to no tenant (on a failed key there is not
// even a key to name one). It runs outside the request's marker, where the
// unbound-org guard below does not apply; in production that guard is not
// installed, so the row is written exactly as before. Never wrap a read in it:
// keeping an API-key read from crossing tenants is what the guard is for.
export function outsideApiKeyRequest<T>(fn: () => T): T {
  return apiKeyRequestStorage.exit(fn);
}

// Loud in development, logged in production: authenticating by API key outside
// `withApiKey()` means whatever the handler reads next is unscoped.
export function assertApiKeyRequestContext(caller: string): void {
  if (apiKeyRequestStorage.getStore()) return;
  const message =
    `${caller} ran outside runAsApiKeyRequest(): an API-key request must establish a tenant ` +
    'context before it reads anything. Route it through withApiKey() in src/lib/apiKey.ts (#1546).';
  if (process.env.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console -- no logger in here: it reads the org from this file's seam
    console.error(message);
    return;
  }
  throw new Error(message);
}

// The runtime half of the guard: while an API-key request has no organisation
// bound, a query on a tenant-anchored model would read every tenant's rows. In
// development that throws instead. `ApiKey` itself is exempt — the key lookup
// and its `lastUsedAt` stamp are what resolve the org in the first place.
function ensureApiKeyOrgGuard(): void {
  if (process.env.NODE_ENV === 'production') return;
  if (globalForPrisma.apiKeyOrgGuardInstalled) return;
  globalForPrisma.apiKeyOrgGuardInstalled = true;

  prisma.$use(async (params, next) => {
    const store = apiKeyRequestStorage.getStore();
    if (store && !store.orgId && params.model && params.model !== 'ApiKey' && TENANT_MODELS.has(params.model)) {
      throw new Error(
        `prisma.${params.model}.${params.action}() ran in an API-key request with no organisation ` +
          'bound — it would read every tenant. Run the handler inside runWithApiKeyOrg() (#1546).',
      );
    }
    return next(params);
  });
}

// Convenience wrapper for API route handlers: resolve the request's org from the
// session and run the handler with that tenant context bound.
//
//   export async function GET() {
//     const session = await getServerSession(authOptions);
//     return withTenantScope(session, async () => { ...existing handler... });
//   }
export function withTenantScope<T>(session: Session | null | undefined, fn: () => T): T {
  return runWithOrg(resolveOrgId(session), fn);
}

// Publish this engine to the client-safe seam (src/lib/tenantAmbient.ts) so
// modules that must not import THIS file — it pulls in node:async_hooks, which
// webpack refuses to bundle for a client graph — can still read the bound org
// and run a query outside the tenant filter. `src/lib/settings.ts` is the one
// that needs both; see the header there. Evaluating this module is what
// registers it, and any request that binds a tenant has evaluated it, because
// `withTenantScope` above is how the binding happens.
registerTenantAmbient({
  currentOrgId,
  runUnscoped: (fn) => runWithOrg(null, fn),
});
