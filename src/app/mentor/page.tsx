import { getServerSession } from 'next-auth';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { redirect } from 'next/navigation';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { MentorAttentionQueue } from '@/components/MentorAttentionQueue';
import { MenteeOnboardingWizard } from '@/components/MenteeOnboardingWizard';
import { UpcomingMeetingBanner } from '@/components/UpcomingMeetingBanner';
import { ReferralLinkCard } from '@/components/ReferralLinkCard';
import { AnnouncementsCard } from '@/components/AnnouncementsCard';
import { MentorImpactCard } from '@/components/MentorImpactCard';
import { getServerDictionary } from "@/i18n/server";
import { I18nScope } from '@/i18n/scope';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getAttentionItems } from '@/lib/mentorAttention';
import { getLastContacts } from '@/lib/lastContact';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { StageBadge } from '@/components/ui/StageBadge';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { InteractionTypeBadge } from '@/components/InteractionTypeBadge';
import { Users, BookOpen, Building2, Calendar, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { formatDate } from '@/lib/relativeTime';
import { interactionTypeStyle } from '@/lib/interactionTypes';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { mentorlessShellTarget } from '@/lib/salesSurface';
import { getMentorImpact } from '@/lib/mentorImpact';
import { DocumentReviewQueue } from '@/components/DocumentReviewQueue';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import { contentLang } from '@/lib/contentLanguage';

async function getMentorData(mentorId: string) {
  const relations = await prisma.mentorshipRelation.findMany({
    where: { mentorId },
    include: {
      mentee: {
        select: {
          id: true,
          fullName: true,
          email: true,
          university: true,
          department: true,
          graduationYear: true,
          skills: true,
          phone: true,
          cvUrl: true,
        },
      },
      company: { select: { id: true, name: true, industry: true } },
      // Only the count: the cards' "last contact" line comes from
      // getLastContacts below, and the "Recent interactions" panel has its own
      // query. Selecting three logs per relation here fed nothing.
      // Contacts only (#3902): an unanswered call is an attempt, counted on its own.
      _count: { select: { interactions: { where: CONTACT_INTERACTION_WHERE } } },
    },
    orderBy: { startDate: 'desc' },
  });

  const recentInteractions = await prisma.interactionLog.findMany({
    where: { relation: { mentorId } },
    include: {
      relation: {
        include: {
          mentee: { select: { fullName: true } },
        },
      },
    },
    orderBy: { date: 'desc' },
    take: 10,
  });

  // The mentee cards say "last contact N days ago", and contact includes the
  // 1:1 message thread — not just what somebody remembered to log
  // (lib/lastContact.ts).
  const lastContacts = await getLastContacts(
    relations.map((r) => ({ id: r.id, menteeId: r.menteeId })),
  );

  return { relations, recentInteractions, lastContacts };
}

async function MentorDashboard() {
  const session = await getServerSession(authOptions);
  // The layout gates unauthenticated users, but the session can be revoked
  // (e.g. "sign out of all devices") between that check and this render, in
  // which case session is null here — redirect instead of crashing.
  if (!session?.user?.id) redirect('/auth/signin');

  // First-run redirect to the mentor onboarding wizard (#911). Stamped
  // before the redirect fires, so a mentor who skips or abandons the wizard
  // is never sent back here automatically — only the very first dashboard
  // visit after becoming a mentor triggers it. Scoped to an actual MENTOR
  // (not an ADMIN using the mentor-mode switch, who never has this field
  // meaningfully set and must never be bounced into the mentor wizard).
  //
  // A vertical without mentorship has no mentor shell and no wizard: the layout
  // sends such a mentor on (a sales rep to /sales), but the page renders in
  // parallel with it, and this redirect used to win — a freshly invited sales
  // rep's first sign-in ended on /onboarding, a 404 there (#3647). Said here
  // too, so the outcome never depends on which of the two redirects lands first.
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!capabilities.includes('mentorship')) redirect(mentorlessShellTarget(session.user.role, capabilities));
  if (session.user.role === 'MENTOR') {
    const seen = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { mentorOnboardingSeenAt: true },
    });
    if (!seen?.mentorOnboardingSeenAt) {
      await prisma.user.update({
        where: { id: session.user.id },
        data: { mentorOnboardingSeenAt: new Date() },
      });
      redirect('/onboarding');
    }
  }

  const { t, locale } = await getServerDictionary();
  const { relations, recentInteractions, lastContacts } = await getMentorData(session.user.id);
  const attention = await getAttentionItems(session.user.id, { orgId: await settingsOrgOf(session) });
  // Private to this mentor, never compared; null (not rendered) with no
  // relations yet — see src/lib/mentorImpactRule.ts.
  const impact = await getMentorImpact(session, locale);

  const activeRelations = relations.filter((r) => r.status === 'ACTIVE');
  const stages = await resolvePipelineStages(session.user.orgId, locale);
  const stageKeys = stages.map((s) => s.key);

  return (
    <div>
      <OnboardingChecklist />
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          {t.mentor.welcomeBack}, {session.user.name}
        </h1>
        <p className="text-gray-500 mt-1">{t.mentor.dashSubtitle}</p>
      </div>

      <UpcomingMeetingBanner />

      {/* Volunteers itself while a newly joined mentee still needs onboarding (#51). */}
      <MenteeOnboardingWizard />

      {/* Documents of my mentees waiting on my review step (#1859); silent when none. */}
      <DocumentReviewQueue hideWhenEmpty />

      <MentorAttentionQueue items={attention.items} dormantCount={attention.dormantCount} t={t} locale={locale} />

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-8">
        <Card>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-100 rounded-xl flex items-center justify-center">
              <Users className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{activeRelations.length}</p>
              <p className="text-sm text-gray-500">{t.mentor.activeMentees}</p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-green-100 rounded-xl flex items-center justify-center">
              <BookOpen className="h-6 w-6 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {relations.reduce((sum, r) => sum + r._count.interactions, 0)}
              </p>
              <p className="text-sm text-gray-500">{t.mentor.totalInteractions}</p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-purple-100 rounded-xl flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6 text-purple-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{relations.length - activeRelations.length}</p>
              <p className="text-sm text-gray-500">{t.mentor.completedRelations}</p>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Mentees */}
        <Card>
          <CardHeader>
            <CardTitle>{t.mentor.myMentees}</CardTitle>
            <CardDescription>{t.mentor.currentRelationships}</CardDescription>
          </CardHeader>
          <div className="space-y-4">
            {activeRelations.length === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400 text-center py-4">{t.mentor.noActiveMentees}</p>
            )}
            {activeRelations.map((rel) => {
              const lastContact = lastContacts.get(rel.id);
              const daysSince = lastContact
                ? Math.floor((Date.now() - lastContact.at.getTime()) / (1000 * 60 * 60 * 24))
                : null;

              return (
                <div key={rel.id} className="border border-gray-100 rounded-xl p-4">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <Link
                        href={`/mentor/mentees/${rel.id}`}
                        className="font-medium text-gray-900 hover:text-blue-600 hover:underline dark:text-gray-100"
                      >
                        {rel.mentee.fullName}
                      </Link>
                      <p className="text-xs text-gray-500">{rel.mentee.university}</p>
                    </div>
                    {/* Every row here is active, so the badge says WHERE the pair is. */}
                    <div className="flex flex-shrink-0 flex-col items-end gap-1">
                      <StageBadge
                        label={stageLabel(stages, rel.pipelineStatus, locale)}
                        paint={boardColumnPaint(rel.pipelineStatus, stageKeys, stages.find((s) => s.key === rel.pipelineStatus)?.color)}
                        testId={`mentee-stage-${rel.id}`}
                      />
                      {/* Paused / ended early / re-matched … (#1774). */}
                      <RelationLifecycleBadge relation={rel} hideLive />
                    </div>
                  </div>
                  {rel.company && (
                    <p className="flex items-center gap-1 text-xs text-gray-600 mb-2">
                      <Building2 className="h-3 w-3 flex-shrink-0 text-gray-400" aria-hidden="true" />
                      <span className="truncate">{rel.company.name}</span>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1 mb-3">
                    {(rel.mentee.skills as string[]).slice(0, 3).map((skill) => (
                      <Badge key={skill} variant="info" className="text-xs">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {daysSince !== null
                        ? daysSince === 0
                          ? t.mentor.interactedToday
                          : t.mentor.lastInteraction.replace('{d}', String(daysSince))
                        : t.mentor.noInteractionsYet}
                    </span>
                    <Link
                      href={`/mentor/mentees/${rel.id}`}
                      className="text-blue-600 hover:underline"
                    >
                      {t.mentor.viewDetails} →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Recent Interactions */}
        <Card>
          <CardHeader>
            <CardTitle>{t.mentor.recentInteractions}</CardTitle>
            <CardDescription>{t.mentor.latestInteractions}</CardDescription>
          </CardHeader>
          <div className="space-y-3">
            {recentInteractions.length === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400 text-center py-4">{t.mentor.noInteractionsYet}</p>
            )}
            {recentInteractions.map((interaction) => (
              <div key={interaction.id} className="flex items-start gap-3 py-2 border-b border-gray-50 last:border-0">
                <div
                  className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${interactionTypeStyle(interaction.type).dot}`}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <InteractionTypeBadge type={interaction.type} className="text-xs" />
                    <span className="text-xs text-gray-500">
                      {t.mentor.interactionWith.split('{name}')[0]}
                      <Link
                        href={`/mentor/mentees/${interaction.relation.id}`}
                        className="hover:text-blue-600 hover:underline"
                      >
                        {interaction.relation.mentee.fullName}
                      </Link>
                      {t.mentor.interactionWith.split('{name}')[1]}
                    </span>
                  </div>
                  <p lang={contentLang(interaction.notes)} className="text-sm text-gray-700 truncate">{interaction.notes}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    {formatDate(interaction.date, locale)}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-gray-100">
            <Link href="/mentor/interactions" className="text-sm text-blue-600 hover:underline">
              {t.mentor.viewAllInteractions} →
            </Link>
          </div>
        </Card>
      </div>

      {/* The people first; what is only read now and then comes after them. */}
      <div className="mt-8">
        {impact && <MentorImpactCard impact={impact} t={t} />}
        <div className="mb-6">
          <AnnouncementsCard />
        </div>
        <ReferralLinkCard />
      </div>
    </div>
  );
}

// The dashboard's own dictionary namespaces (#4112): the mentor layout ships only
// its chrome, and this page has no directory of its own to put a layout in.
export default function ScopedMentorDashboard() {
  return (
    <I18nScope scope="mentor/index">
      <MentorDashboard />
    </I18nScope>
  );
}
