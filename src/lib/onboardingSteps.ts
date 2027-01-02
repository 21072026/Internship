import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { orgScoped, resolveOrgId } from '@/lib/orgScope';
import { checklistGuidanceKey, isGuidanceDismissed } from '@/lib/guidance';
import { sessionCan } from '@/lib/authz';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { WITHOUT_ACCESS_WHERE } from '@/lib/menteeAccount';
import { hasSalesSurface } from '@/lib/salesSurface';

// Role-aware first-run checklist state for the current user (GET /api/onboarding and the
// dashboards, which draw it with the page so nothing moves afterwards).
// Returns ordered steps with { key, done, href, optional?, guideKey } plus the
// server-side `dismissed` flag (UserGuidanceState, keyed `checklist:<ROLE>`).
//
// Every `done` is DERIVED from a count or a column: nothing here stores "the
// user says they did this", so the checklist can never claim a step is finished
// when the rows that prove it are gone. `guideKey` names the localised
// explanation the UI opens behind the step; it equals the step key today, but
// is sent explicitly so two steps could share one guide later.

export interface OnboardingStep {
  key: string;
  done: boolean;
  href: string;
  optional?: boolean;
  guideKey: string;
}

// Attach the guide key to a step. One place, so a new step cannot ship without
// one (and `npm run check:i18n` then catches a guide missing in TR or DE).
function withGuides(steps: Omit<OnboardingStep, 'guideKey'>[]): OnboardingStep[] {
  return steps.map((s) => ({ ...s, guideKey: s.key }));
}

export interface OnboardingState {
  role: string;
  dismissed: boolean;
  steps: OnboardingStep[];
}

/** `openOnly`: a closed checklist is not drawn, so its steps are not counted either. */
export async function onboardingState(session: Session, { openOnly = false } = {}): Promise<OnboardingState> {
  const isAdmin = await sessionCan(session, 'program.read');

  return withTenantScope(session, async () => {
    const { id, role } = session.user;
    const dismissed = await isGuidanceDismissed(id, checklistGuidanceKey(role));
    if (openOnly && dismissed) return { role, dismissed, steps: [] };

    if (role === 'MENTEE') {
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          university: true,
          skills: true,
          publicProfile: true,
          cvFile: { select: { id: true } },
          menteeRelations: { where: { status: 'ACTIVE' }, orderBy: { startDate: 'desc' }, take: 1, select: { id: true } },
          _count: { select: { menteeRelations: true, mentorshipRequests: { where: { status: 'PENDING' } } } },
        },
      });
      const skills = Array.isArray(user?.skills) ? (user!.skills as unknown[]) : [];
      const relationId = user?.menteeRelations[0]?.id;
      const saidHello = relationId ? await prisma.message.findFirst({ where: { relationId, senderId: id }, select: { id: true } }) : null;
      return {
        role,
        dismissed,
        steps: withGuides([
          // Only with somebody to write to: an invited mentee has a mentor from
          // the first minute, and the pair starts with one message.
          ...(relationId ? [{ key: 'sayHello', done: !!saidHello, href: `/messages/${relationId}` }] : []),
          { key: 'profile', done: !!(user?.university && skills.length > 0), href: '/portal/profile' },
          { key: 'cv', done: !!user?.cvFile, href: '/portal/profile' },
          // What the first two are for. Assigned by an admin counts as well.
          { key: 'requestMentor', done: !!user && user._count.menteeRelations + user._count.mentorshipRequests > 0, href: '/portal#mentor-request' },
          // Optional, as its own guide says: publishing oneself is a choice.
          { key: 'public', done: !!user?.publicProfile, href: '/portal/profile', optional: true },
        ]),
      };
    }

    // A sales rep works on /sales; the mentor's steps below lead into pages their
    // vertical does not have.
    if (role === 'MENTOR' && hasSalesSurface(role, await shellCapabilities(session.user.orgId))) {
      const tenant = await tenantWhere(session);
      const own = withinTenant({ mentorId: id }, tenant);
      const [lead, planned, plannedBefore, contact] = await Promise.all([
        prisma.mentorshipRelation.findFirst({ where: withinTenant({ mentorId: id }, tenant), select: { id: true } }),
        prisma.mentorshipRelation.findFirst({ where: withinTenant({ mentorId: id, nextActionAt: { not: null } }, tenant), select: { id: true } }),
        // A follow-up that was planned and is done or cleared still counts.
        prisma.followUpEvent.findFirst({ where: { actorId: id, toAt: { not: null } }, select: { id: true } }),
        prisma.interactionLog.findFirst({ where: { relation: own, autoLogged: false }, select: { id: true } }),
      ]);
      return {
        role,
        dismissed,
        steps: withGuides([
          { key: 'firstLead', done: !!lead, href: '/sales/leads?new=lead' },
          { key: 'logContact', done: !!contact, href: '/sales/leads' },
          { key: 'planFollowUp', done: !!(planned || plannedBefore), href: '/sales/leads?view=noNextStep' },
        ]),
      };
    }

    if (role === 'MENTOR') {
      const [user, availabilitySlots] = await Promise.all([
        prisma.user.findUnique({
          where: { id },
          select: { bio: true, interests: true, skills: true, mentorCapacity: true },
        }),
        prisma.availabilitySlot.count({ where: { mentorId: id } }),
      ]);
      const skills = Array.isArray(user?.skills) ? (user!.skills as unknown[]) : [];
      return {
        role,
        dismissed,
        steps: withGuides([
          { key: 'bio', done: !!user?.bio?.trim(), href: '/mentor/profile' },
          { key: 'interestsOrSkills', done: !!user?.interests?.trim() || skills.length > 0, href: '/mentor/profile' },
          { key: 'mentorCapacity', done: user?.mentorCapacity != null, href: '/mentor/profile' },
          { key: 'availability', done: availabilitySlots > 0, href: '/mentor/availability' },
        ]),
      };
    }

    if (isAdmin) {
      // The launch list a programme owner actually has to work through, not the
      // three rows the dashboard happened to have. StageSla / PipelineStage /
      // DocumentRequirement / EvaluationTemplate carry a REQUIRED orgId and are
      // not tenant-anchored by the central middleware, so they are scoped here
      // the way their own admin routes do it (resolveOrgId + an explicit where).
      const orgId = resolveOrgId(session);
      // The steps follow the org's vertical (#2348): a vertical without
      // `mentorship` has no /admin/mentorship (gatePage closes it — the step
      // was a 404), so its pairing steps point at the deal board; one without
      // `evaluations` has no evaluation framework to set up at all.
      const capabilities = await shellCapabilities(session.user.orgId);
      const relationsHref = capabilities.includes('mentorship') ? '/admin/mentorship' : '/admin/board';
      const hasEvaluations = capabilities.includes('evaluations');
      const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { vertical: true, publicHost: true } }) : null;
      const isSales = org?.vertical === 'MARKETING';
      const leadOwner = isSales && orgId ? await resolveDefaultLeadOwner(orgId) : null;
      const openInvitation = { used: false, revokedAt: null, expiresAt: { gt: new Date() } };
      const [
        stages,
        slas,
        documentRequirements,
        evaluationTemplates,
        mentors,
        mentees,
        companies,
        relations,
        interactions,
        mentorInvites,
        menteeInvites,
        withoutAccess,
        withoutLink,
      ] = await Promise.all([
        orgId ? prisma.pipelineStage.count({ where: { orgId } }) : Promise.resolve(0),
        // `days: not null` since #1439: a StageSla row can exist for its board
        // WIP limit alone, and setting a column depth is not the same as having
        // answered "how long may somebody wait here" — the step this counts.
        orgId ? prisma.stageSla.count({ where: { orgId, days: { not: null } } }) : Promise.resolve(0),
        orgId ? prisma.documentRequirement.count({ where: { orgId } }) : Promise.resolve(0),
        orgId ? prisma.evaluationTemplate.count({ where: { orgId, active: true } }) : Promise.resolve(0),
        // The sample programme (#2066) never ticks a step off: made-up people are
        // not the customer's first mentor.
        prisma.user.count({ where: orgScoped({ role: 'MENTOR' as const, sampleData: false }, orgId) }),
        prisma.user.count({ where: orgScoped({ role: 'MENTEE' as const, sampleData: false }, orgId) }),
        // Scoped like the user counts above. Unscoped, a new organisation's
        // admin saw "Add a company", "Assign the first mentorship" and "Log the
        // first conversation" ticked off by OTHER tenants' rows. InteractionLog
        // has no orgId of its own; it is reached through its relation.
        prisma.company.count({ where: orgScoped({ sampleData: false }, orgId) }),
        prisma.mentorshipRelation.count({ where: orgScoped({ sampleData: false }, orgId) }),
        prisma.interactionLog.count({ where: { relation: { ...(orgId ? { orgId } : {}), sampleData: false } } }),
        // Inviting is done once the invitation is out; its answer is not the admin's step.
        prisma.invitationToken.count({ where: orgScoped({ role: 'MENTOR' as const, ...openInvitation }, orgId) }),
        prisma.invitationToken.count({ where: orgScoped({ role: 'MENTEE' as const, ...openInvitation }, orgId) }),
        // People brought in from a list cannot sign in until they get a link;
        // who has a live one is waiting on themselves, not on the admin.
        prisma.user.count({ where: orgScoped({ role: 'MENTEE' as const, ...WITHOUT_ACCESS_WHERE }, orgId) }),
        prisma.user.count({
          where: orgScoped(
            { role: 'MENTEE' as const, ...WITHOUT_ACCESS_WHERE, passwordResetTokens: { none: { purpose: 'SET_INITIAL' as const, used: false, expiresAt: { gt: new Date() } } } },
            orgId,
          ),
        }),
      ]);
      return {
        role,
        dismissed,
        steps: withGuides([
          // People and the first deal/pair first, configuration after: a new
          // tenant learns what the product does from its own first record, not
          // from three settings screens in front of it.
          { key: 'inviteMentors', done: mentors + mentorInvites > 0, href: '/admin/invite?role=MENTOR' },
          // A marketing lead never signs in: "add your first leads" opens the
          // new-lead dialog, not an invitation mail to the customer.
          { key: 'inviteMentees', done: mentees + menteeInvites > 0, href: isSales ? '/admin/companies?new=lead' : '/admin/invite?role=MENTEE' },
          // Only for an organization that has such people. Optional: a programme
          // may keep records of people who never sign in.
          ...(capabilities.includes('mentorship') && withoutAccess > 0
            ? [{ key: 'giveAccess', done: withoutLink === 0, href: '/admin/candidates?noAccess=1', optional: true }]
            : []),
          { key: 'addCompany', done: companies > 0, href: '/admin/companies' },
          { key: 'assignMentorship', done: relations > 0, href: relationsHref },
          // Optional for the same reason the mentor's "schedule a meeting" is:
          // the first logged conversation is a milestone, not a setup task, and
          // it must never keep the card open once the setup is finished.
          { key: 'firstInteraction', done: interactions > 0, href: relationsHref, optional: true },
          // Only where the org's own website has a demo form: without a default
          // owner each request waits until an admin places it (#2580).
          ...(isSales && org?.publicHost
            ? [{ key: 'leadOwner', done: leadOwner !== null, href: '/admin/settings?tab=sales#default-lead-owner' }]
            : []),
          // Optional: custom stages are a premium feature and the built-in
          // pipeline is a perfectly good answer, so an org that keeps the
          // defaults must not be held one step short for ever. There is no
          // stored "I accepted the defaults" flag — that would be exactly the
          // self-reported progress the rest of this list avoids.
          {
            key: 'configurePipeline',
            done: stages > 0,
            href: orgId ? `/admin/organizations/${orgId}/pipeline` : '/admin/organizations',
            optional: true,
          },
          { key: 'setStageSlas', done: slas > 0, href: '/admin/settings?tab=pipeline' },
          // A sales team need not collect paperwork at all.
          { key: 'documentRequirements', done: documentRequirements > 0, href: '/admin/documents?tab=requirements', optional: isSales || undefined },
          ...(hasEvaluations ? [{ key: 'evaluationTemplate', done: evaluationTemplates > 0, href: '/admin/settings?tab=evaluation' }] : []),
        ]),
      };
    }

    return { role, dismissed, steps: [] };
  });
}
