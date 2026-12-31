import { LEAD_ADDRESS_SELECT, leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';
import { prisma } from '@/lib/prisma';
import { inCallerTenant } from '@/lib/tenantFilter';
import { outsideProgram } from '@/lib/programReach';

// The little card behind a person's name (#1166).
//
// The rule for who may see one is deliberately narrow and easy to state: **you
// can look up anyone whose name the app already shows you**. Concretely, that is
// a mentorship counterpart, someone on a project with you, someone in a
// conversation with you, or the other side of a request still waiting for a
// decision — plus everyone IN THEIR TENANT, for an admin (#2542 follow-up:
// "everyone" was the whole database while MT_ENFORCE_ISOLATION is off, so a
// MARKETING admin could open an INTERNSHIP mentee's card, e-mail included).
// Anything else is denied,
// so a role added later (COMPANY, SOURCE, whatever comes next) gets nothing
// until it is named here rather than inheriting a view it was never granted.

export interface CardViewer {
  id: string;
  role: string;
}

/** Whether `viewer` is allowed to see a summary card for `personId`. */
export async function canViewPersonCard(viewer: CardViewer, personId: string): Promise<boolean> {
  if (viewer.role === 'ADMIN') return (await adminSharesTenant(viewer.id, personId)) && !(await outsideProgram(viewer, { personId }));
  // Your own card is always yours.
  if (viewer.id === personId) return true;
  if (viewer.role !== 'MENTOR' && viewer.role !== 'MENTEE') return false;

  // A mentorship either way round — the relation is what puts the two names on
  // each other's screens in the first place.
  const relation = await prisma.mentorshipRelation.findFirst({
    where: {
      OR: [
        { mentorId: viewer.id, menteeId: personId },
        { mentorId: personId, menteeId: viewer.id },
      ],
    },
    select: { id: true },
  });
  if (relation) return true;

  // A project they both work on (either as members or through a relation
  // attached to the project) — the group chat roster already names everyone.
  const sharedProject = await prisma.project.findFirst({
    where: {
      AND: [
        { OR: [{ members: { some: { userId: viewer.id } } }, { relations: { some: { menteeId: viewer.id } } }] },
        { OR: [{ members: { some: { userId: personId } } }, { relations: { some: { menteeId: personId } } }] },
      ],
    },
    select: { id: true },
  });
  if (sharedProject) return true;

  // A conversation they are both in (covers DMs started outside a mentorship).
  const sharedConversation = await prisma.conversation.findFirst({
    where: {
      AND: [
        { participants: { some: { userId: viewer.id } } },
        { participants: { some: { userId: personId } } },
      ],
    },
    select: { id: true },
  });
  if (sharedConversation) return true;

  // A pending request puts two names on one screen *before* either of the
  // relationships above exists: the project owner reading "X wants to join",
  // and the mentor reading "Y applied to you". Deciding on a person you cannot
  // look up is exactly the moment the card is most useful, so both sides of an
  // open request may see each other — and no further, since the row disappears
  // once it is decided (approval creates the membership/relation that then
  // carries the permission on its own).
  const joinRequest = await prisma.projectJoinRequest.findFirst({
    where: {
      status: 'PENDING',
      OR: [
        { userId: personId, project: projectLedBy(viewer.id) },
        { userId: viewer.id, project: projectLedBy(personId) },
      ],
    },
    select: { id: true },
  });
  if (joinRequest) return true;

  const application = await prisma.mentorshipRequest.findFirst({
    where: {
      status: 'PENDING',
      OR: [
        { menteeId: personId, preferredMentorId: viewer.id },
        { menteeId: viewer.id, preferredMentorId: personId },
      ],
    },
    select: { id: true },
  });
  return !!application;
}

/**
 * Is `personId` in the same tenant as the admin `viewerId`? Both orgs are read
 * from the rows, not from the session, so the rule needs nothing from the
 * caller and a stale JWT cannot widen it. A missing person is false (→ 404).
 */
async function adminSharesTenant(viewerId: string, personId: string): Promise<boolean> {
  const rows = await prisma.user.findMany({
    where: { id: { in: [viewerId, personId] } },
    select: { id: true, orgId: true },
  });
  const viewer = rows.find((r) => r.id === viewerId);
  const person = rows.find((r) => r.id === personId);
  if (!viewer || !person) return false;
  return inCallerTenant(person.orgId, viewer.orgId);
}

/** Who may decide a project's join requests — the isProjectOwner rule as a where-filter. */
function projectLedBy(userId: string) {
  return {
    OR: [
      { ownerUserId: userId },
      { members: { some: { userId, role: 'OWNER' as const } } },
    ],
  };
}

export interface PersonCard {
  id: string;
  fullName: string;
  role: string;
  preferredLanguage: string | null;
  avatarUrl: string | null;
  university: string | null;
  department: string | null;
  targetPosition: string | null;
  /** Present only for a mentee with an active mentorship. */
  pipelineStatus: string | null;
  mentorName: string | null;
  companyName: string | null;
  /**
   * The active mentorship, but only when the *viewer* is its mentor: it is what
   * keys /mentor/mentees/<relationId>, the mentor-side profile page.
   */
  relationId: string | null;
  /** Only for viewers who can actually email them — see loadPersonCard. */
  email: string | null;
}

/**
 * The summary a card shows. `email` is included only for an admin or the
 * person's own mentor: the card offers an "email them" action, and an address
 * that no one on screen is allowed to write to has no business being in the
 * payload.
 */
export async function loadPersonCard(viewer: CardViewer, personId: string): Promise<PersonCard | null> {
  const person = await prisma.user.findUnique({
    where: { id: personId },
    select: {
      id: true,
      fullName: true,
      role: true,
      email: true,
      preferredLanguage: true,
      avatarUrl: true,
      university: true,
      department: true,
      targetPosition: true,
      menteeRelations: {
        where: { status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
        take: 1,
        select: {
          id: true,
          pipelineStatus: true,
          mentorId: true,
          mentor: { select: { fullName: true } },
          company: { select: { name: true } },
          contact: { select: { email: true } },
        },
      },
      company: LEAD_ADDRESS_SELECT.company,
    },
  });
  if (!person) return null;

  const active = person.menteeRelations[0] ?? null;
  const mayEmail = viewer.role === 'ADMIN' || (!!active && active.mentorId === viewer.id);

  return {
    id: person.id,
    fullName: person.fullName,
    role: person.role,
    preferredLanguage: person.preferredLanguage,
    avatarUrl: person.avatarUrl,
    university: person.university,
    department: person.department,
    targetPosition: person.targetPosition,
    pipelineStatus: active?.pipelineStatus ?? null,
    mentorName: active?.mentor?.fullName ?? null,
    companyName: active?.company?.name ?? null,
    relationId: active && active.mentorId === viewer.id ? active.id : null,
    email: mayEmail ? realEmail(person.email, leadAddress({ company: person.company, menteeRelations: person.menteeRelations })) : null,
  };
}
