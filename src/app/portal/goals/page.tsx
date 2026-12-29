import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { getServerDictionary } from '@/i18n/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { GoalsPanel } from '@/components/GoalsPanel';
import { KudosPanel } from '@/components/KudosPanel';
import { AgendaPanel } from '@/components/AgendaPanel';
import { SessionNotePanel } from '@/components/SessionNotePanel';
import { EvaluationPanel } from '@/components/EvaluationPanel';
import { WeeklyReportsPanel } from '@/components/WeeklyReportsPanel';
import { InterviewPrep } from '@/components/InterviewPrep';
import { PracticeInterview } from '@/components/PracticeInterview';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Target } from 'lucide-react';
import { ArchivedNotice } from '@/components/ArchivedNotice';
import { SkillProgressCard } from '@/components/SkillProgressCard';
import { skillProgressOf } from '@/lib/skillLevels';
import { menteeRelationWhere, pickMenteeRelation } from '@/lib/menteeRelation';
import { signInHere } from '@/lib/signInHere';

export default async function PortalGoalsPage() {
  const session = await getServerSession(authOptions);
  // The layout gates unauthenticated users, but the session can be revoked
  // between the layout check and this render (e.g. "sign out of all devices"),
  // in which case session is null here — redirect instead of crashing.
  if (!session?.user?.id) redirect(await signInHere());
  const { t, locale } = await getServerDictionary();

  const [user, relations] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { targetPosition: true },
    }),
    // ACTIVE, else the latest COMPLETED one shown read-only (#1408).
    prisma.mentorshipRelation.findMany({
      where: menteeRelationWhere(session.user.id),
      select: { id: true, status: true, startDate: true, completedAt: true, mentor: { select: { id: true, fullName: true } } },
    }),
  ]);
  const { relation, isArchived } = pickMenteeRelation(relations);
  // Growth on the skills the mentee rated (#1822) — theirs, with or without a
  // live mentorship, so it renders in both branches below.
  const skillProgress = await skillProgressOf(session.user.id, locale);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.portal.tabs.goals}</h1>
        <p className="text-gray-500 mt-1">{t.portal.goalsSubtitle}</p>
      </div>

      {skillProgress.length > 0 && (
        <div className="mb-6">
          <SkillProgressCard rows={skillProgress} t={t.skillConfirm} />
        </div>
      )}

      {relation ? (
        <div className="space-y-6">
          {isArchived && <ArchivedNotice title={t.portal.archived.title} hint={t.portal.archived.hint} />}
          <GoalsPanel relationId={relation.id} readOnly={isArchived} starterGoals={false} />
          {/* The session agenda (#1843), the same list the mentor sees, ticked
              live from either side; read-only once the mentorship is over. */}
          <AgendaPanel relationId={relation.id} readOnly={isArchived} />
          <SessionNotePanel relationId={relation.id} readOnly={isArchived} />
          {/* Deliberately still writable on an archive: the feedback a mentee
              gives about their mentor is most likely to be written once the
              mentorship is over, and /api/evaluations accepts it. Only the
              actions that need a live mentorship are closed above and below. */}
          <div id="evaluations" className="scroll-mt-20"><EvaluationPanel relationId={relation.id} audience="MENTOR" /></div>
          <div id="weekly-reports" className="scroll-mt-20"><WeeklyReportsPanel relationId={relation.id} mode="mentee" readOnly={isArchived} /></div>
          {/* A thank-you to the mentor (#1868) — still open on an archive: the
              end of a mentorship is exactly when one is written. */}
          <div id="kudos" className="scroll-mt-20"><KudosPanel relationId={relation.id} recipient={relation.mentor} /></div>
        </div>
      ) : (
        <Card>
          {/* Everything on this page hangs off a mentorship, so with no mentor
              the only honest next step is the one thing the mentee controls. */}
          <EmptyState
            testId="portal-goals"
            icon={Target}
            role="MENTEE"
            title={t.emptyStates.portalGoals.title}
            byRole={{
              MENTEE: {
                body: t.emptyStates.portalGoals.menteeBody,
                action: { label: t.emptyStates.portalGoals.menteeCta, href: '/portal/profile' },
              },
            }}
          />
        </Card>
      )}

      {/* Works without a relation, as on the dashboard — always shown. */}
      <InterviewPrep defaultPosition={user?.targetPosition} />
      {/* Rehearse it, text only, with a private after-action report (#2051). */}
      <PracticeInterview />
    </div>
  );
}
