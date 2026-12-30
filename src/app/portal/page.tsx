import { Suspense } from 'react';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { UpcomingMeetingBanner } from '@/components/UpcomingMeetingBanner';
import { UpcomingMeetings } from '@/components/UpcomingMeetings';
import { MentorshipRequestPanel } from '@/components/MentorshipRequestPanel';
import { MentorOffersPortalPanel } from '@/components/MentorOffersPortalPanel';
import { OfferCard } from '@/components/OfferCard';
import { JourneyTracker } from '@/components/JourneyTracker';
import { AnnouncementsCard } from '@/components/AnnouncementsCard';
import { ReferralLinkCard } from '@/components/ReferralLinkCard';
import { getServerDictionary } from '@/i18n/server';
import { I18nScope } from '@/i18n/scope';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { User, Building2, ExternalLink, MessageCircle, FolderKanban, ArrowRight, Route } from 'lucide-react';
import Link from 'next/link';
import { formatDate } from '@/lib/relativeTime';
import { cadenceLabel } from '@/lib/relationSchedule';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { loadMenteeProjects } from '@/lib/menteeProjects';
import { missingRequirementsForUser } from '@/lib/documentRequirements';
import type { Locale } from '@/i18n/config';
import { FileWarning } from 'lucide-react';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { ArchivedNotice } from '@/components/ArchivedNotice';
import { menteeRelationWhere, pickMenteeRelation } from '@/lib/menteeRelation';
import { daysInStage } from '@/lib/stageClock';
import { REAL_STAGE_MOVE } from '@/lib/stageChange';
import { profileCompleteness } from '@/lib/profileCompleteness';
import { ProfileProgressMeter } from '@/components/ProfileProgressMeter';
import { AgreementCard } from '@/components/AgreementCard';
import { agreementBlockFor } from '@/lib/mentoringAgreement';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { signInHere } from '@/lib/signInHere';

// #916: the dashboard is a SUMMARY. The heavier panels live on sub-routes so
// deep links and the back button work and the phone page stays short:
//   /portal/journey  — JourneyTracker + full mentorship card (company, interactions)
//   /portal/goals    — GoalsPanel · EvaluationPanel · WeeklyReportsPanel · InterviewPrep
//   /portal/requests — QuestionsPanel · MeetingRequestsPanel
// NotesPanel lives ONLY on /portal/notes now (it used to render twice), and the
// read-only profile card moved out entirely — /portal/profile is the profile.
async function getMenteeData(menteeId: string, locale: Locale) {
  const [user, relations, visibilityConsent, projects, missingDocuments] = await Promise.all([
    prisma.user.findUnique({
      where: { id: menteeId },
      // Exactly the fields the completeness rule reads (src/lib/profileCompleteness.ts).
      select: {
        skills: true, targetPosition: true, cvUrl: true, university: true, department: true,
        interests: true, city: true, graduationYear: true, bio: true,
      },
    }),
    // ACTIVE, else the latest COMPLETED one shown as an archive (#1408) — a
    // finished mentorship is a record, not an empty portal.
    prisma.mentorshipRelation.findMany({
      where: menteeRelationWhere(menteeId),
      select: {
        id: true,
        status: true,
        startDate: true,
        completedAt: true,
        pipelineStatus: true,
        kind: true,
        // The stage clock (#1724): the org's per-stage deadline when one is
        // configured, plus the newest recorded move so the shared helper can
        // date the current stage. One extra row per relation, not the trail.
        stageDeadline: true,
        // Real moves only (#2264) — a no-op row is the newest one and would
        // restart the mentee's own "days in this stage".
        statusChanges: { where: REAL_STAGE_MOVE, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
        mentor: { select: { id: true, fullName: true, publicProfile: true } },
        // What the pair agreed to (#1784), read-only for the mentee.
        expectedEndDate: true,
        expectedMeetingIntervalWeeks: true,
        // The pair's agreed next steps (#1795), on the archived record.
        closurePlan: true,
        // Where it stands (#1774): paused, completed or ended — and why.
        lifecycleState: true,
        endReasonCode: true,
      },
    }),
    // Has the mentee ever decided on company visibility (#527)? A row means
    // decided (granted OR revoked) — the nudge below only targets the undecided.
    prisma.userConsent.findUnique({
      where: { userId_type: { userId: menteeId, type: 'TALENT_POOL_VISIBILITY' } },
      select: { id: true },
    }),
    // The projects this mentee is on (#1114). Loaded separately rather than as
    // `activeRelation.project`, because membership can also come from a
    // ProjectMember row with no relation behind it — see lib/menteeProjects.ts.
    loadMenteeProjects(menteeId, 3),
    missingRequirementsForUser(menteeId, locale),
  ]);

  const { relation, isArchived } = pickMenteeRelation(relations);
  return { user, relation, isArchived, visibilityDecided: !!visibilityConsent, projects, missingDocuments };
}

async function PortalDashboard({
  searchParams,
}: {
  searchParams: Promise<{ mentor?: string }>;
}) {
  const session = await getServerSession(authOptions);
  // The layout gates unauthenticated users, but the session can be revoked
  // between the layout check and this render (e.g. "sign out of all devices"),
  // in which case session is null here — redirect instead of crashing.
  if (!session?.user?.id) redirect(await signInHere());
  const { t, locale } = await getServerDictionary();
  const { user, relation, isArchived, visibilityDecided, projects, missingDocuments } = await getMenteeData(session.user.id, locale);
  // The mentoring agreement (#1792): a prompt on the live pairing, never a gate
  // — nothing below is disabled while it is unaccepted.
  const agreement = relation && !isArchived && (await shellCapabilities(session.user.orgId)).includes('mentorship')
    ? await agreementBlockFor(relation.id, session.user.id, locale)
    : null;
  // "Request this mentor" deep link (#1773). The panel below reads the same
  // param client-side; the dashboard needs it too, because the panel is not
  // mounted at all while a mentorship is active — and an unacknowledged click
  // is a dead end.
  const requestedMentorId = (await searchParams).mentor ?? '';

  // Light gamification: a true, data-derived meter instead of the old
  // university-and-skills boolean. Renders nothing once the profile is full.
  const completeness = profileCompleteness(user);

  return (
    <div>
      <OnboardingChecklist />
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          {t.portal.welcome}, {session.user.name}!
        </h1>
        <p className="text-gray-500 mt-1">{t.portal.dashSubtitle}</p>
      </div>


      {/* Half an hour before a meeting, and for as long as it runs (#51 follow-up). */}
      <UpcomingMeetingBanner />

      {missingDocuments.length > 0 && (
        <Card className="mb-6 border-amber-200 dark:border-amber-800" data-testid="missing-documents-card">
          <CardHeader><div className="flex items-center gap-2"><FileWarning className="h-5 w-5 text-amber-600 dark:text-amber-400" /><CardTitle>{t.documentRequirements.portalTitle}</CardTitle></div></CardHeader>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">{t.documentRequirements.portalHint}</p>
          <ul className="mb-4 list-disc pl-5 text-sm text-gray-800 dark:text-gray-200">{missingDocuments.map((requirement) => <li key={requirement.id}>{requirement.label}</li>)}</ul>
          <Link href="/portal/profile#documents" className="inline-flex items-center rounded-lg bg-amber-700 px-3 py-2 text-sm font-medium text-white hover:bg-amber-800">{t.documentRequirements.uploadCta}</Link>
        </Card>
      )}

      <ProfileProgressMeter completeness={completeness} labels={t.portal.profileProgress} variant="dashboard" />

      {/* Company-visibility nudge (#527): shown only while the mentee has never
          decided on the TALENT_POOL_VISIBILITY consent. Granting OR declining
          in Account settings makes it disappear — no nagging after a decision. */}
      {!visibilityDecided && (
        <div data-testid="visibility-nudge" className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-xl flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between dark:bg-blue-900/20 dark:border-blue-800">
          <div>
            <p className="font-medium text-blue-800 dark:text-blue-200">{t.portal.visibilityNudge}</p>
            <p className="text-sm text-blue-600 dark:text-blue-300 mt-0.5">{t.portal.visibilityNudgeHint}</p>
          </div>
          <Link
            href="/account"
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors flex-shrink-0 sm:ml-4"
          >
            {t.portal.visibilityNudgeCta}
          </Link>
        </div>
      )}

      {/* Also offered to a mentee whose mentorship is archived (#1408): finishing
          one round is a reason to ask for the next mentor, not a reason to lose
          the way to ask. */}
      {/* Suspense boundary: the panel reads ?mentor=<id> with useSearchParams
          to preselect the requested mentor (#1773). */}
      {(!relation || isArchived) ? (
        <Suspense fallback={null}>
          {/* Mentor Offers (#1809): the opt-in and any open offers. */}
          <MentorOffersPortalPanel />
          <div id="mentor-request" className="scroll-mt-20"><MentorshipRequestPanel /></div>
        </Suspense>
      ) : requestedMentorId ? (
        <div
          className="mb-6 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700"
          data-testid="request-mentor-active-mentorship"
        >
          {t.mentorDirectory.requestedMentorActiveMentorship}
        </div>
      ) : null}

      {/* Offer card (#809) — kept above the fold: an offer needing a decision is
          the single most time-sensitive thing a mentee can see here. */}
      {relation && !isArchived && (
        <div className="mb-6">
          <OfferCard />
        </div>
      )}

      {/* Journey / pipeline stage — the "where am I" strip stays on the summary
          (#692); the full mentorship detail lives on /portal/journey. */}
      {/* A coaching pair is outside the hiring funnel (#1507): no stage strip. */}
      {relation && relation.kind !== 'COACHING' && (
        <div className="mb-6">
          <JourneyTracker
            summary
            status={relation.pipelineStatus}
            /* An archived (COMPLETED) mentorship has no running clock — see
               StageClockChip for the same rule on the mentor's side. */
            daysInStage={isArchived ? null : daysInStage(relation)}
            stageDeadline={relation.stageDeadline?.toISOString() ?? null}
          />
        </div>
      )}

      {/* Upcoming meetings (#914): when is my meeting, what's the link —
          answered on the first screen, with in-app RSVP and .ics download. */}
      <UpcomingMeetings canRequestMeeting={!!relation && !isArchived} />

      {/* Compact mentor card: who my mentor is + the two actions a mentee
          reaches for daily. Company details and the interaction history moved
          to /portal/journey. */}
      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            <CardTitle>{t.portal.myMentorship}</CardTitle>
          </div>
        </CardHeader>
        {!relation ? (
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <User className="h-8 w-8 text-gray-400" />
            </div>
            <p className="text-gray-500 font-medium">{t.portal.noMentor}</p>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              {t.portal.noMentorHint}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={relation.status} />
                  {/* Paused / ended early / re-matched … (#1774); live pairs say Active already. */}
                  <RelationLifecycleBadge relation={relation} hideLive />
              {/* "Completed" is the moment it ended, so it reads as a distance;
                  "Since" is the mentorship's start date and stays a date. */}
              <span className="text-xs text-gray-400">
                {isArchived && relation.completedAt ? (
                  <>
                    {t.portal.archived.completedOn} <RelativeTime date={relation.completedAt} />
                  </>
                ) : (
                  `${t.portal.since} ${formatDate(relation.startDate, locale)}`
                )}
              </span>
            </div>
            {!isArchived && (relation.expectedEndDate || relation.expectedMeetingIntervalWeeks) && (
              <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="portal-relation-schedule">
                {[
                  relation.expectedEndDate
                    ? t.relationSchedule.endsOn.replace('{date}', formatDate(relation.expectedEndDate, locale, { timeZone: 'UTC' }))
                    : null,
                  relation.expectedMeetingIntervalWeeks
                    ? t.relationSchedule.meets.replace('{rhythm}', cadenceLabel(t.relationSchedule, relation.expectedMeetingIntervalWeeks).toLowerCase())
                    : null,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
            {isArchived && <ArchivedNotice title={t.portal.archived.title} hint={t.portal.archived.hint} />}
            {isArchived && relation.closurePlan && (
              <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700" data-testid="closure-plan">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t.closure.archivedPlan}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">{relation.closurePlan}</p>
              </div>
            )}
            <div className="p-4 bg-blue-50 rounded-xl">
              <p className="text-xs font-medium text-blue-700 uppercase tracking-wide mb-2">
                {t.portal.yourMentor}
              </p>
              <p className="font-semibold text-gray-900">
                <PersonHoverCard personId={relation.mentor.id} name={relation.mentor.fullName} role="MENTOR" />
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/messages/${relation.id}`} className="inline-flex items-center gap-1.5 bg-blue-600 text-white text-sm px-3 py-1.5 rounded-lg hover:bg-blue-700 transition-colors">
                  <MessageCircle className="h-4 w-4" />
                  {t.portal.messageMentor}
                </Link>
                <Link href="/portal/journey" className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-100 transition-colors">
                  <Route className="h-4 w-4" />
                  {t.portal.tabs.journey}
                </Link>
                {relation.mentor.publicProfile === true && (
                  <Link href={`/p/${relation.mentor.id}`} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-100 transition-colors">
                    <ExternalLink className="h-4 w-4" />
                    {t.portal.viewMentorProfile}
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>

      {relation && agreement && <AgreementCard relationId={relation.id} agreement={agreement} />}

      {/* Re-match (#1801): a mentee with a LIVE pairing used to have no way to
          say "this isn't working" — the `!relation || isArchived` gate above
          hid the request panel from exactly the people who needed a way out,
          and the only exit was an admin marking the relation COMPLETED, which
          records a success that never happened. It sits directly under the
          mentor card because that is where someone unhappy with their mentor
          looks, and it stays collapsed behind a quiet link so it is reachable
          without shouting at everyone whose pairing is fine. */}
      {relation && !isArchived && (
        <Suspense fallback={null}>
          <MentorshipRequestPanel rematchRelationId={relation.id} />
        </Suspense>
      )}

      {/* Projects (#1114). Outside the mentorship card on purpose: a mentee can
          be a project member without an active relation, and hiding the card in
          that branch would reproduce the invisibility this fixes. */}
      {projects.length > 0 && (
        <div className="mt-6">
          <Card data-testid="portal-projects-card">
            <CardHeader className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <FolderKanban className="h-5 w-5 text-blue-600" />
                {t.portal.projects.title}
              </CardTitle>
              <Link href="/portal/projects" className="text-sm text-blue-600 hover:underline">
                {t.portal.projects.viewAll}
              </Link>
            </CardHeader>
            <div className="space-y-2">
              {projects.map((p) => (
                <Link
                  key={p.id}
                  href={`/projects/${p.id}`}
                  className="flex items-center gap-3 p-3 rounded-xl bg-blue-50 hover:bg-blue-100 transition-colors"
                  data-testid={`portal-dashboard-project-${p.id}`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{p.name}</p>
                    {p.owner && (
                      <p className="text-xs text-gray-500">
                        {t.projects.by} {p.owner}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="h-4 w-4 text-blue-600 ml-auto flex-shrink-0" />
                </Link>
              ))}
            </div>
          </Card>
        </div>
      )}

      <div className="my-6">
        <AnnouncementsCard />
      </div>
      {/* "Invite your circle" (#51): anyone who signs up through this link is
          credited to this mentee as their source. */}
      <ReferralLinkCard />
    </div>
  );
}

// The dashboard's own dictionary namespaces (#4112): the portal layout ships only
// its chrome, and this page has no directory of its own to put a layout in.
export default function ScopedPortalDashboard({ searchParams }: { searchParams: Promise<{ mentor?: string }> }) {
  return (
    <I18nScope scope="portal/index">
      <PortalDashboard searchParams={searchParams} />
    </I18nScope>
  );
}
