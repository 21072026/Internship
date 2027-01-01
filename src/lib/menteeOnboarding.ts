import { prisma } from '@/lib/prisma';
import { stageGroupKey } from '@/lib/pipeline';
import { createStartStageResolver, resolvePipelineStages, type StartStageResolver } from '@/lib/pipelineStages';

// Mentor-side onboarding wizard (#51).
//
// When a mentee joins the site or one of a mentor's projects there is a first
// week of work that always looks the same: say hello, book the kick-off call,
// hand over the starter goals, get them into the project and its group chat, and
// move them off the first pipeline stage. That was tribal knowledge; this turns
// it into a checklist the mentor can follow.
//
// Most steps can be *observed* rather than asked about — a message exists, a
// meeting exists, goals are assigned — so the checklist derives what it can and
// only falls back to a stored tick (MenteeOnboarding.steps) for the rest. A
// stored tick always wins, so a mentor can mark something done that happened
// outside the app.

export const ONBOARDING_STEPS = [
  'welcomeMessage',
  'kickoffMeeting',
  'projectAndChat',
  'goals',
  'pipeline',
  'profileReview',
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

// The stage a relation starts on is per tenant, not a constant (#1634): a
// custom-stage org starts its relations on its own first on-path stage, so
// comparing against a hardcoded `APPLICATION_100` would report the "move them
// off the first stage" step as already done the second the relation exists —
// and it is derived, so a mentor could never un-tick it. `startStageKey` is the
// single definition of "the first stage"; this asks it per org.

export interface OnboardingState {
  menteeId: string;
  menteeName: string;
  relationId: string | null;
  projectId: string | null;
  startedAt: string | null;
  dismissedAt: string | null;
  /** step → done, with `auto` telling the UI it was observed, not ticked. */
  steps: Record<OnboardingStep, { done: boolean; auto: boolean }>;
  remaining: number;
}

function readStoredSteps(value: unknown): Partial<Record<OnboardingStep, boolean>> {
  if (!value || typeof value !== 'object') return {};
  const raw = value as Record<string, unknown>;
  const out: Partial<Record<OnboardingStep, boolean>> = {};
  for (const step of ONBOARDING_STEPS) if (raw[step] === true) out[step] = true;
  return out;
}

/**
 * Build the checklist for one mentor ↔ mentee pair. Returns null when the two
 * are not connected at all (no mentorship and no shared project), which is the
 * authorization rule for the wizard.
 */
export async function loadOnboardingState(
  mentorId: string,
  menteeId: string,
  startStage: StartStageResolver = createStartStageResolver(),
): Promise<OnboardingState | null> {
  const mentee = await prisma.user.findUnique({
    where: { id: menteeId },
    select: { id: true, fullName: true, role: true, cvUrl: true, university: true, bio: true },
  });
  if (!mentee || mentee.role !== 'MENTEE') return null;

  const [relation, sharedProject, record] = await Promise.all([
    prisma.mentorshipRelation.findFirst({
      where: { mentorId, menteeId },
      orderBy: { startDate: 'desc' },
      select: { id: true, orgId: true, startDate: true, pipelineStatus: true, projectId: true },
    }),
    prisma.projectMember.findFirst({
      where: { userId: menteeId, project: { members: { some: { userId: mentorId } } } },
      select: { projectId: true },
    }),
    prisma.menteeOnboarding.findUnique({
      where: { mentorId_menteeId: { mentorId, menteeId } },
      select: { steps: true, dismissedAt: true, projectId: true },
    }),
  ]);
  if (!relation && !sharedProject) return null;

  const projectId = sharedProject?.projectId ?? relation?.projectId ?? record?.projectId ?? null;

  const [messageCount, meetingCount, goalCount] = await Promise.all([
    prisma.message.count({
      where: {
        senderId: mentorId,
        OR: [
          ...(relation ? [{ relationId: relation.id }] : []),
          { conversation: { type: 'DIRECT', participants: { some: { userId: menteeId } } } },
        ],
      },
    }),
    relation ? prisma.meeting.count({ where: { relationId: relation.id } }) : Promise.resolve(0),
    prisma.projectTask.count({ where: { assigneeId: menteeId } }),
  ]);

  const stored = readStoredSteps(record?.steps);
  const firstStage = relation ? await startStage(relation.orgId) : null;
  const observed: Record<OnboardingStep, boolean> = {
    welcomeMessage: messageCount > 0,
    kickoffMeeting: meetingCount > 0,
    projectAndChat: Boolean(sharedProject),
    goals: goalCount > 0,
    pipeline: Boolean(relation && relation.pipelineStatus !== firstStage),
    // Nothing observable: "did you actually look at their profile/CV?".
    profileReview: false,
  };

  const steps = Object.fromEntries(
    ONBOARDING_STEPS.map((step) => [
      step,
      { done: observed[step] || stored[step] === true, auto: observed[step] },
    ])
  ) as OnboardingState['steps'];

  return {
    menteeId,
    menteeName: mentee.fullName,
    relationId: relation?.id ?? null,
    projectId,
    startedAt: relation?.startDate ? relation.startDate.toISOString() : null,
    dismissedAt: record?.dismissedAt ? record.dismissedAt.toISOString() : null,
    steps,
    remaining: ONBOARDING_STEPS.filter((s) => !(observed[s] || stored[s] === true)).length,
  };
}

/**
 * How recently a mentee has to have joined for the wizard to volunteer itself.
 * It says "new here, this is the first week": at 60 days it still stood above
 * everything else for an intern seven weeks into the internship.
 */
export const ONBOARDING_PROMPT_DAYS = 30;

/**
 * The mentees this mentor still has onboarding work for: joined recently, the
 * checklist is not complete, and the mentor has not dismissed it.
 */
export async function pendingOnboardings(mentorId: string): Promise<OnboardingState[]> {
  const since = new Date(Date.now() - ONBOARDING_PROMPT_DAYS * 24 * 60 * 60 * 1000);
  const [relations, sharedMembers] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: { mentorId, status: 'ACTIVE' },
      select: { menteeId: true, orgId: true, startDate: true, pipelineStatus: true },
    }),
    prisma.projectMember.findMany({
      where: {
        role: 'MENTEE',
        addedAt: { gte: since },
        project: { members: { some: { userId: mentorId, role: { in: ['OWNER', 'MENTOR'] } } } },
      },
      select: { userId: true },
    }),
  ]);
  // Nobody needs a first week who has finished the internship or left it. A list
  // brought in from elsewhere starts every pair today, whatever stage it is at,
  // and the dashboard told the mentor to say hello to people already hired.
  const beyond = new Set<string>();
  for (const orgId of new Set(relations.map((r) => r.orgId))) {
    const past = new Set(
      (await resolvePipelineStages(orgId)).filter((s) => s.isOffPath || stageGroupKey(s) === 'result').map((s) => s.key),
    );
    for (const r of relations) if (r.orgId === orgId && past.has(r.pipelineStatus)) beyond.add(r.menteeId);
  }
  const menteeIds = [
    ...new Set([...relations.filter((r) => r.startDate >= since).map((r) => r.menteeId), ...sharedMembers.map((m) => m.userId)]),
  ].filter((id) => !beyond.has(id));
  if (menteeIds.length === 0) return [];

  // One resolver for the whole roster: every mentee here is almost certainly in
  // the same org, so this is a single stage lookup rather than one per mentee.
  const startStage = createStartStageResolver();
  const states = await Promise.all(menteeIds.map((id) => loadOnboardingState(mentorId, id, startStage)));
  return states
    .filter((s): s is OnboardingState => s !== null && !s.dismissedAt && s.remaining > 0)
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
}
