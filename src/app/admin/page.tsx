import { getServerSession } from 'next-auth';
import { Onboarding } from '@/components/Onboarding';
import { UpcomingMeetingBanner } from '@/components/UpcomingMeetingBanner';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { CURRENT_LINK_WHERE } from '@/lib/dealChainWhere';
import { LEAD_ADDRESS_SELECT, leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { programGrantsFor, scopeForRole } from '@/lib/authzScope';
import { grantRelationTerms, NOBODY, programMenteeWhere, programRelationWhere } from '@/lib/programScopeRule';
import type { Prisma } from '@prisma/client';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Users, Building2, BookOpen, Bell } from 'lucide-react';
import Link from 'next/link';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { getServerDictionary } from '@/i18n/server';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { clipSkillLabel } from '@/lib/skills';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { getPlan } from '@/lib/plans';
import { WaitingInquiries } from '@/components/admin/WaitingInquiries';
import { waitingInquiries } from '@/lib/waitingInquiries';
import { SampleProgram } from '@/components/admin/SampleProgram';
import { actorFromSession, can } from '@/lib/authz';
import { May } from '@/lib/adminTierClient';
import { FirstRunPanel } from '@/components/FirstRunPanel';
import { invitationProgress } from '@/lib/invitationProgress';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { CLOCK_RUNS_FOR, overdueStageWhere } from '@/lib/stageClock';
import { endingPairWhere, evaluationDueWhere, pairAttentionWhere } from '@/lib/quietNow';
import { ENDING_FILTER } from '@/lib/relationEnding';
import { EVALUATION_DUE_FILTER } from '@/lib/evaluationDueRule';
import { pendingDraftCount } from '@/lib/outboundDrafts';
import { CLOSE_LATE_FILTER, NOTICE_GIVEN_FILTER, TRIAL_ENDING_FILTER, closeLateWhere, customerDateWhere } from '@/lib/customerDates';
import { TRIAL_EXPIRED_STAGE_KEY } from '@/lib/trialReminderRule';
import { ADMIN_REVIEW_SCOPE, dueReviewIds } from '@/lib/documentReviewStore';
import { resolveOrgId } from '@/lib/orgScope';
import { overdueBefore } from '@/lib/taskDue';
import { DAY_MS } from '@/lib/stageClock';
import { SELF_PAUSED_DRAIN_WHERE } from '@/lib/auditDrainRule';
import { rulesInTrouble } from '@/lib/automation/admin';
import { nudgesInTrouble } from '@/lib/nudges/admin';
import { PAST_END_FILTER, pastEndWhere } from '@/lib/runningProject';
import { SWITCHED_OFF_WEBHOOK_WHERE, keyEndingWhere } from '@/lib/integrationsWaiting';
import { OVERDUE_FILTER, FOLLOW_UP_LATE_FILTER, OWNER_OFF_FILTER, QUIET_FILTER, UNASSIGNED_FILTER, ownerOffWhere, unassignedMenteeWhere } from '@/lib/unassignedCandidates';
import { I18nScope } from '@/i18n/scope';

// Bound to the caller's org (#2356): this is a server component, so its Prisma
// reads do not pass through an API route's `withTenantScope` — without binding
// the tenant context here, the central middleware sees no org and the dashboard
// counts every tenant's mentees, mentors and mentorships (a cross-org leak once
// MT_ENFORCE_ISOLATION is on). A no-op while the flag is off — which is why
// every query below ALSO carries the tenant filter by hand (#2542): this is the
// first screen every admin opens, and with the flag off it listed the newest
// mentees of every tenant (name, e-mail, university, skills) to a MARKETING
// admin. `tenantWhere` is the same rule the scoped API routes use.
async function getStats(session: Session | null, stages: Awaited<ReturnType<typeof resolvePipelineStages>>) {
  const tenant = await tenantWhere(session);
  // A PROGRAM_ADMIN's dashboard counts and lists only its programmes (#1577):
  // every query below takes these conjuncts, `{}` for every other tier.
  const grants = session ? await programGrantsFor(session.user) : null;
  const rel = (grants ? programRelationWhere(grants) : {}) as Prisma.MentorshipRelationWhereInput;
  const mentees = (grants ? programMenteeWhere(grants) : {}) as Prisma.UserWhereInput;
  const mentors = (grants
    ? (grantRelationTerms(grants).length ? { mentorRelations: { some: rel } } : NOBODY)
    : {}) as Prisma.UserWhereInput;
  const companies = (grants
    ? (grantRelationTerms(grants).length ? { mentorships: { some: rel } } : NOBODY)
    : {}) as Prisma.CompanyWhereInput;
  return withTenantScope(session, async () => {
  const orgId = resolveOrgId(session);
  const projects = session ? await scopeForRole(session.user, 'project') : null;
  const ending = await endingPairWhere(resolveOrgId(session));
  const [quiet, late] = await Promise.all([QUIET_FILTER, FOLLOW_UP_LATE_FILTER].map((f) => pairAttentionWhere(f, resolveOrgId(session))));
  // People, by the where of the list the number opens.
  const waitingCount = (waiting: Prisma.MentorshipRelationWhereInput | null) => prisma.user.count({
    where: withinTenant<Prisma.UserWhereInput>(
      { AND: [{ role: 'MENTEE', isActive: true, menteeRelations: { some: { AND: [waiting ?? {}, rel] } } }, mentees] },
      tenant,
    ),
  });
  const [menteeCount, mentorCount, companyCount, activeRelations, recentRelations, recentCandidates, pipelineGroups, overdueCount, totalRelations, unassignedCount, quietCount, lateCount, ownerOffCount, trialEndingCount, noticeGivenCount, closeLateCount, endingCount, evaluationDueCount, joinRequestCount, mentorRequestCount, dueReviews, heldMailCount, pastEndCount, webhooksOffCount, keysEndingCount, drainsPausedCount, rulesTroubledCount, nudgesTroubledCount, sampleCount, myDueCount] =
    await Promise.all([
      prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'MENTEE', isActive: true }, mentees] }, tenant) }),
      prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'MENTOR', isActive: true }, mentors] }, tenant) }),
      prisma.company.count({ where: withinTenant<Prisma.CompanyWhereInput>({ AND: [{ archivedAt: null }, companies] }, tenant) }),
      prisma.mentorshipRelation.count({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [{ status: 'ACTIVE' }, rel] }, tenant) }),
      prisma.mentorshipRelation.findMany({
        where: withinTenant<Prisma.MentorshipRelationWhereInput>(rel, tenant),
        take: 5,
        orderBy: { startDate: 'desc' },
        include: {
          mentor: { select: { id: true, fullName: true } },
          mentee: { select: { id: true, fullName: true } },
          company: { select: { name: true } },
        },
      }),
      prisma.user.findMany({
        where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'MENTEE', isActive: true }, mentees] }, tenant),
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          ...LEAD_ADDRESS_SELECT,
          university: true,
          skills: true,
          graduationYear: true,
          createdAt: true,
        },
      }),
      prisma.mentorshipRelation.groupBy({
        by: ['pipelineStatus'],
        // A handed-over record is one record, as on the analytics page (#4274).
        where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [rel, CURRENT_LINK_WHERE] }, tenant),
        _count: { _all: true },
      }),
      // Stage service levels (#817): the overdue count existed only inside the
      // analytics page, which is one click too far for the number that means
      // "somebody is waiting and nobody noticed".
      // People, by the where of the list it opens (?status=overdue).
      prisma.user.count({
        where: withinTenant<Prisma.UserWhereInput>(
          { AND: [{ role: 'MENTEE' }, CLOCK_RUNS_FOR, { menteeRelations: { some: { AND: [overdueStageWhere(stages), rel] } } }, mentees] },
          tenant,
        ),
      }),
      // Any relation of its own, in any state (#1751): zero means a brand-new
      // tenant, which gets the first-run panel. A sample pair is not a first pair.
      prisma.mentorshipRelation.count({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [{ sampleData: false }, rel] }, tenant) }),
      // The admin's queue (#1440): active candidates with no ACTIVE relation —
      // the same set as /admin/candidates?status=unassigned, which it links to.
      prisma.user.count({
        where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'MENTEE', isActive: true }, unassignedMenteeWhere(), mentees] }, tenant),
      }),
      // Nobody was in contact for as long as the mentor reminder waits: the
      // people behind /admin/candidates?status=quiet, by the same where.
      waitingCount(quiet),
      // The planned follow-up day has passed: ?status=follow-up-late.
      waitingCount(late),
      waitingCount(ownerOffWhere()),
      // MARKETING: ?status=trial-ending and ?status=notice-given. No other funnel has these stages.
      waitingCount(customerDateWhere(TRIAL_ENDING_FILTER)),
      waitingCount(customerDateWhere(NOTICE_GIVEN_FILTER)),
      waitingCount(closeLateWhere(stages)),
      // Pairs, by the where of /admin/mentorship?attention=ending.
      prisma.mentorshipRelation.count({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [ending, rel] }, tenant) }),
      // ?attention=evaluation-due.
      prisma.mentorshipRelation.count({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [evaluationDueWhere(), rel] }, tenant) }),
      // Projects somebody asked to join and nobody answered: /admin/projects?status=REQUESTS, by that list's scope.
      projects ? prisma.project.count({ where: withinTenant<Prisma.ProjectWhereInput>({ AND: [projects, { joinRequests: { some: { status: 'PENDING' } } }] }, tenant) }) : 0,
      // Two queues of the whole organization, which a PROGRAM_ADMIN is not shown:
      // the requests above /admin/mentorship and the documents above /admin/documents.
      grants ? 0 : prisma.mentorshipRequest.count({ where: { status: 'PENDING', mentee: { is: withinTenant<Prisma.UserWhereInput>({}, tenant) } } }),
      !grants && orgId ? dueReviewIds(orgId, ADMIN_REVIEW_SCOPE) : [],
      // MARKETING: mail to leads and customers somebody has to release, /admin/outbox.
      grants || !session ? 0 : pendingDraftCount({ id: session.user.id, role: session.user.role, orgId }),
      // /admin/projects?status=PAST_END, by that list's scope.
      projects ? prisma.project.count({ where: withinTenant<Prisma.ProjectWhereInput>({ AND: [projects, pastEndWhere()] }, tenant) }) : 0,
      // /admin/integrations, which a PROGRAM_ADMIN cannot open.
      grants ? 0 : prisma.webhook.count({ where: { ...SWITCHED_OFF_WEBHOOK_WHERE, orgId } }),
      grants ? 0 : prisma.apiKey.count({ where: withinTenant<Prisma.ApiKeyWhereInput>(keyEndingWhere(), tenant) }),
      !grants && orgId ? prisma.auditDrain.count({ where: { ...SELF_PAUSED_DRAIN_WHERE, orgId } }) : 0,
      // Rules that are on and do not do their job: /admin/automations and /admin/nudges mark the same ones.
      !grants && orgId ? rulesInTrouble(orgId) : 0,
      !grants && orgId ? nudgesInTrouble(orgId) : 0,
      prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ sampleData: true }, tenant) }),
      // The viewer's own, by the badge /todos puts on them: overdue or due today.
      prisma.projectTask.count({ where: { assigneeId: session?.user.id ?? '', done: false, archivedAt: null, dueDate: { lt: new Date(overdueBefore().getTime() + DAY_MS) } } }),
    ]);

  const pipelineCounts = Object.fromEntries(
    pipelineGroups.map((g) => [g.pipelineStatus, g._count._all])
  ) as Record<string, number>;

  return {
    menteeCount,
    mentorCount,
    companyCount,
    activeRelations,
    recentRelations,
    recentCandidates,
    pipelineCounts,
    overdueCount,
    totalRelations,
    unassignedCount,
    quietCount,
    lateCount,
    ownerOffCount,
    endingCount,
    evaluationDueCount,
    joinRequestCount,
    mentorRequestCount,
    dueReviewCount: dueReviews.length,
    heldMailCount,
    pastEndCount,
    webhooksOffCount,
    keysEndingCount,
    myDueCount,
    drainsPausedCount,
    rulesTroubledCount,
    nudgesTroubledCount,
    trialEndingCount,
    noticeGivenCount,
    closeLateCount,
    sampleCount,
    programScoped: grants !== null,
  };
  });
}

async function AdminDashboard() {
  const session = await getServerSession(authOptions);
  const { locale, t } = await getServerDictionary();
  const stages = await resolvePipelineStages(session?.user.orgId, locale);
  const stats = await getStats(session, stages);
  // The first-run panel (#1751): three steps to the first pair, or — in a
  // vertical without `mentorship` — to the first deal.
  // Never for a PROGRAM_ADMIN (#1577): zero rows in its scope is not a new tenant.
  const capabilities = await shellCapabilities(session?.user.orgId);
  const hasMentorship = capabilities.includes('mentorship');
  const firstRun = !stats.programScoped && stats.totalRelations === 0;
  const tenant = firstRun ? await tenantWhere(session) : null;
  const invited = tenant
    ? { mentors: await invitationProgress('MENTOR', tenant), mentees: hasMentorship ? await invitationProgress('MENTEE', tenant) : null }
    : null;
  // Where the people and pairing cards lead (#2348): /admin/mentors and
  // /admin/mentorship are mentorship segments, closed by gatePage in a vertical
  // without the module — a MARKETING admin clicking them got a 404. There the
  // reps are users and the relations are deals on the board.
  const mentorsHref = hasMentorship ? '/admin/mentors' : '/admin/users?role=MENTOR';
  const relationsHref = hasMentorship ? '/admin/mentorship' : '/admin/board';
  const people = (status: string) => `/admin/candidates?status=${status}`;
  const pairs = (attention: string) => `/admin/mentorship?attention=${attention}`;
  // An expired trial stays where it is until somebody decides it.
  const expired = stages.find((s) => s.key === TRIAL_EXPIRED_STAGE_KEY);
  const waitingWork = [
    { id: 'my-todos', count: stats.myDueCount, label: t.todos.dueWaiting, href: '/todos' },
    { id: 'held-mail', count: hasMentorship ? 0 : stats.heldMailCount, label: t.outbox.waiting, href: '/admin/outbox' },
    { id: 'owner-off', count: stats.ownerOffCount, label: t.candidates.ownerOff, href: people(OWNER_OFF_FILTER) },
    { id: 'overdue', count: stats.overdueCount, label: t.candidates.stageOverdue, href: people(OVERDUE_FILTER) },
    { id: 'follow-up-late', count: stats.lateCount, label: t.listView.followUpLate, href: people(FOLLOW_UP_LATE_FILTER) },
    { id: 'trial-ending', count: stats.trialEndingCount, label: t.trialEnd.endingFilter, href: people(TRIAL_ENDING_FILTER) },
    { id: 'trial-expired', count: expired ? stats.pipelineCounts[expired.key] ?? 0 : 0, label: expired?.label ?? '', href: people(TRIAL_EXPIRED_STAGE_KEY) },
    { id: 'close-late', count: hasMentorship ? 0 : stats.closeLateCount, label: t.dealValue.closeLate, href: people(CLOSE_LATE_FILTER) },
    { id: 'notice-given', count: stats.noticeGivenCount, label: t.contractEnd.title, href: people(NOTICE_GIVEN_FILTER) },
    { id: 'ending', count: hasMentorship ? stats.endingCount : 0, label: t.relationSchedule.endingFilter, href: pairs(ENDING_FILTER) },
    { id: 'evaluation-due', count: capabilities.includes('evaluations') ? stats.evaluationDueCount : 0, label: t.relationSchedule.evaluationFilter, href: pairs(EVALUATION_DUE_FILTER) },
    { id: 'mentor-requests', count: hasMentorship ? stats.mentorRequestCount : 0, label: t.mentorshipRequests.queueTitle, href: '/admin/mentorship' },
    { id: 'document-reviews', count: capabilities.includes('documents') ? stats.dueReviewCount : 0, label: t.documentReview.queueTitle, href: '/admin/documents' },
    { id: 'join-requests', count: capabilities.includes('projects') ? stats.joinRequestCount : 0, label: t.projects.waitingToJoin, href: '/admin/projects?status=REQUESTS' },
    { id: 'projects-past-end', count: capabilities.includes('projects') ? stats.pastEndCount : 0, label: t.projects.pastEndRunning, href: `/admin/projects?status=${PAST_END_FILTER}` },
    { id: 'rules-troubled', count: capabilities.includes('pipeline') ? stats.rulesTroubledCount : 0, label: t.automations.inTrouble, href: '/admin/automations' },
    { id: 'nudges-troubled', count: hasMentorship ? stats.nudgesTroubledCount : 0, label: t.nudges.inTrouble, href: '/admin/nudges' },
    { id: 'drains-paused', count: stats.drainsPausedCount, label: t.integrations.auditStreamsPaused, href: '/admin/integrations?tab=api' },
    { id: 'webhooks-off', count: stats.webhooksOffCount, label: t.integrations.webhooksOff, href: '/admin/integrations?tab=api' },
    { id: 'keys-ending', count: stats.keysEndingCount, label: t.integrations.keysEnding, href: '/admin/integrations?tab=api' },
    { id: 'quiet', count: stats.quietCount, label: t.listView.noRecentContact, href: people(QUIET_FILTER) },
    { id: 'unassigned', count: stats.unassignedCount, label: t.candidates.unassigned, href: people(UNASSIGNED_FILTER) },
  ].filter((w) => w.count > 0);
  const waiting = stats.programScoped ? null : await waitingInquiries(session);
  // Loading and removing the sample programme is the org admin's own action
  // (org.settings.write, the routes ask again); any other tier sees neither control.
  const orgId = session?.user.orgId ?? null;
  const actor = orgId && hasMentorship && (firstRun || stats.sampleCount > 0) ? await actorFromSession(session) : null;
  const sampleOrgId = actor && orgId && (await can(actor, 'org.settings.write', { orgId }, session)) ? orgId : null;
  const orgPlan = firstRun && hasMentorship && session?.user.orgId
    ? (await prisma.organization.findUnique({ where: { id: session.user.orgId }, select: { plan: true } }))?.plan
    : null;
  const community = orgPlan === 'FREE' ? getPlan('community')?.limits ?? null : null;

  return (
    <div>
      {/* A customer waiting for an answer comes before the setup steps. */}
      {waiting && <WaitingInquiries t={t.dashboard} count={waiting.count} oldest={waiting.oldest} />}
      {sampleOrgId && stats.sampleCount > 0 && <SampleProgram t={t.firstRun} orgId={sampleOrgId} loaded />}
      {!firstRun && session && <May permission="org.settings.write"><Onboarding session={session} /></May>}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.dashboard.title}</h1>
        <p className="text-gray-500 mt-1">{t.dashboard.subtitle}</p>
      </div>

      {/* Half an hour before a meeting, and for as long as it runs (#51 follow-up). */}
      <UpcomingMeetingBanner />

      {/* Stats Grid */}
      <div className="mb-8 grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
        <Link href="/admin/candidates" className="block">
          <Card className="h-full p-4 sm:p-6 hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex flex-col items-start gap-2 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:gap-4 xl:flex-row xl:items-center xl:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 bg-blue-100 rounded-xl flex items-center justify-center">
                <Users className="h-6 w-6 text-blue-600" />
              </div>
              <div className="w-full min-w-0 break-words hyphens-auto sm:[hyphenate-limit-chars:14_5_4]">
                <p className="text-2xl font-bold text-gray-900">{stats.menteeCount}</p>
                <p className="text-sm text-gray-500">{t.dashboard.mentees}</p>
              </div>
            </div>
          </Card>
        </Link>

        <Link href={mentorsHref} className="block">
          <Card className="h-full p-4 sm:p-6 hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex flex-col items-start gap-2 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:gap-4 xl:flex-row xl:items-center xl:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 bg-green-100 rounded-xl flex items-center justify-center">
                <Users className="h-6 w-6 text-green-600" />
              </div>
              <div className="w-full min-w-0 break-words hyphens-auto sm:[hyphenate-limit-chars:14_5_4]">
                <p className="text-2xl font-bold text-gray-900">{stats.mentorCount}</p>
                <p className="text-sm text-gray-500">{t.dashboard.mentors}</p>
              </div>
            </div>
          </Card>
        </Link>

        <Link href="/admin/companies" className="block">
          <Card className="h-full p-4 sm:p-6 hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex flex-col items-start gap-2 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:gap-4 xl:flex-row xl:items-center xl:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 bg-purple-100 rounded-xl flex items-center justify-center">
                <Building2 className="h-6 w-6 text-purple-600" />
              </div>
              <div className="w-full min-w-0 break-words hyphens-auto sm:[hyphenate-limit-chars:14_5_4]">
                <p className="text-2xl font-bold text-gray-900">{stats.companyCount}</p>
                <p className="text-sm text-gray-500">{t.dashboard.companies}</p>
              </div>
            </div>
          </Card>
        </Link>

        <Link href={relationsHref} className="block">
          <Card className="h-full p-4 sm:p-6 hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex flex-col items-start gap-2 sm:max-lg:flex-row sm:max-lg:items-center sm:max-lg:gap-4 xl:flex-row xl:items-center xl:gap-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 bg-orange-100 rounded-xl flex items-center justify-center">
                <BookOpen className="h-6 w-6 text-orange-600" />
              </div>
              <div className="w-full min-w-0 break-words hyphens-auto sm:[hyphenate-limit-chars:14_5_4]">
                <p className="text-2xl font-bold text-gray-900">{stats.activeRelations}</p>
                <p className="text-sm text-gray-500">{t.dashboard.activeMentorships}</p>
              </div>
            </div>
          </Card>
        </Link>
      </div>

      {firstRun && <May permission="org.settings.write"><FirstRunPanel t={t.firstRun} invited={invited} sales={!hasMentorship} community={community} sampleOrgId={stats.sampleCount === 0 ? sampleOrgId : null} /></May>}
      {/* On a new tenant the three steps come first; the longer list of
          settings follows them instead of being a second "start here" on top. */}
      {firstRun && session && <May permission="org.settings.write"><Onboarding session={session} /></May>}

      {/* Pipeline distribution, and the lists below: empty on a brand-new
          tenant, where the first-run panel above stands in for them. An org
          that already has people but no pairing yet keeps its lists. */}
      {!(firstRun && stats.menteeCount === 0) && (<>
      {/* Only what there is to act on: a permanent row of zeros trains people to
          stop reading it. Each number opens the list it counts, by that list's name for it. */}
      {waitingWork.length > 0 && (
        <Card className="mb-8" data-testid="dashboard-waiting">
          <CardHeader>
            <CardTitle>{t.listView.needsAttention}</CardTitle>
          </CardHeader>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {waitingWork.map(({ id, count, label, href }) => (
              <li key={id}>
                <Link
                  href={href}
                  data-testid={`dashboard-${id}`}
                  className="flex h-full min-h-11 items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 transition-colors hover:border-blue-200 hover:bg-blue-50"
                >
                  <span className="min-w-0 break-words">{label}</span>
                  <span className="shrink-0 text-base font-semibold text-gray-900">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="mb-8">
        <CardHeader>
          <CardTitle>{t.dashboard.pipeline}</CardTitle>
          <CardDescription>{t.dashboard.perStage}</CardDescription>
        </CardHeader>
        {(() => {
          const max = Math.max(1, ...stages.map((s) => stats.pipelineCounts[s.key] ?? 0));
          return (
            <div className="space-y-2">
              {stages.map((s) => {
                const count = stats.pipelineCounts[s.key] ?? 0;
                return (
                  <Link
                    key={s.key}
                    href={`/admin/candidates?status=${s.key}`}
                    className="flex items-center gap-3 rounded-lg px-1 py-0.5 hover:bg-blue-50 transition-colors"
                  >
                    {/* The label is a fixed 224px from `sm` up; on a phone that
                        left no room for the bar (and pushed the count 6px out of
                        the card), so there it takes half the row instead (#1305). */}
                    <span className="text-xs text-gray-600 w-1/2 sm:w-56 flex-shrink-0 break-words sm:truncate">{s.label}</span>
                    <div className="flex-1 bg-gray-100 rounded-full h-2.5 overflow-hidden">
                      <div
                        className="bg-blue-500 h-full rounded-full"
                        style={{ width: `${(count / max) * 100}%` }}
                      />
                    </div>
                    <span className="text-xs font-medium text-gray-700 w-8 text-right flex-shrink-0">{count}</span>
                  </Link>
                );
              })}
              {/* What the bars count (#1440): pairings, not people — so the gap
                  to the mentee total is explained, and the people in it are
                  one click away. */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 mt-2 text-xs text-gray-500">
                <span data-testid="dashboard-pipeline-note">
                  {t.dashboard.pipelineCountsNote.replace(
                    '{n}',
                    String(Object.values(stats.pipelineCounts).reduce((a, b) => a + b, 0)),
                  )}
                </span>
              </div>
            </div>
          );
        })()}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Mentorships */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{t.dashboard.recentMentorships}</CardTitle>
                <CardDescription>{t.dashboard.latestAssignments}</CardDescription>
              </div>
              <Link href={relationsHref} className="text-sm text-blue-600 hover:underline">
                {t.dashboard.viewAll}
              </Link>
            </div>
          </CardHeader>
          <div className="space-y-3">
            {stats.recentRelations.length === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400 text-center py-4">{t.dashboard.noMentorships}</p>
            )}
            {stats.recentRelations.map((rel) => (
              <div key={rel.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">
                    <Link href={`/admin/candidates/${rel.mentee.id}`} className="hover:text-blue-700 hover:underline">
                      {rel.mentee.fullName}
                    </Link>
                    {' → '}
                    <PersonHoverCard personId={rel.mentor.id} name={rel.mentor.fullName} role="MENTOR" />
                  </p>
                  {rel.company && (
                    <p className="text-xs text-gray-500">{rel.company.name}</p>
                  )}
                </div>
                <StatusBadge status={rel.status} />
                  {/* Paused / ended early / re-matched … (#1774); live pairs say Active already. */}
                  <RelationLifecycleBadge relation={rel} hideLive />
              </div>
            ))}
          </div>
        </Card>

        {/* Recent Candidates */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>{t.dashboard.newCandidates}</CardTitle>
                <CardDescription>{t.dashboard.recentlyRegistered}</CardDescription>
              </div>
              <Link href="/admin/candidates" className="text-sm text-blue-600 hover:underline">
                {t.dashboard.viewAll}
              </Link>
            </div>
          </CardHeader>
          <div className="space-y-3">
            {stats.recentCandidates.length === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400 text-center py-4">{t.dashboard.noCandidates}</p>
            )}
            {stats.recentCandidates.map((candidate) => (
              <div key={candidate.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0 break-words">
                  <Link href={`/admin/candidates/${candidate.id}`} className="text-sm font-medium text-gray-900 hover:text-blue-700 hover:underline">
                    {candidate.fullName}
                  </Link>
                  <p className="text-xs text-gray-500">{candidate.university || realEmail(candidate.email, leadAddress(candidate))}</p>
                </div>
                <div className="flex flex-wrap gap-1 max-w-[120px] justify-end">
                  {/* Clipped, with the full text on hover: a row written
                      before #2314 can still hold a whole CV paragraph, and this
                      card is where that first destroyed the layout. */}
                  {(candidate.skills as string[]).slice(0, 2).map((skill) => (
                    <Badge key={skill} variant="info" title={skill} className="max-w-full text-xs">
                      {clipSkillLabel(skill, 24)}
                    </Badge>
                  ))}
                  {(candidate.skills as string[]).length > 2 && (
                    <Badge variant="default" className="text-xs">
                      +{(candidate.skills as string[]).length - 2}
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      </>)}

      {/* Quick Actions */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link href="/admin/companies" className="block">
          <Card className="hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex items-center gap-3">
              <Building2 className="h-5 w-5 text-blue-600" />
              <span className="font-medium text-gray-700">{t.dashboard.quickActions.manageCompanies}</span>
            </div>
          </Card>
        </Link>
        <Link href="/admin/candidates" className="block">
          <Card className="hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex items-center gap-3">
              <Users className="h-5 w-5 text-blue-600" />
              <span className="font-medium text-gray-700">{t.dashboard.quickActions.browseCandidates}</span>
            </div>
          </Card>
        </Link>
        <May permission="org.invite"><Link href="/admin/invite" className="block">
          <Card className="hover:border-blue-200 hover:shadow-md transition-all cursor-pointer">
            <div className="flex items-center gap-3">
              <Bell className="h-5 w-5 text-blue-600" />
              <span className="font-medium text-gray-700">{t.dashboard.quickActions.sendInvitations}</span>
            </div>
          </Card>
        </Link></May>
      </div>
    </div>
  );
}

// The dashboard's own dictionary namespaces (#3599): the admin layout ships only
// its chrome, and this page has no directory of its own to put a layout in.
export default function ScopedAdminDashboard() {
  return (
    <I18nScope scope="admin/index">
      <AdminDashboard />
    </I18nScope>
  );
}
