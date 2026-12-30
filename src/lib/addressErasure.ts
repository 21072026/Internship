// The rows that hold a person's ADDRESS (or their name beside it) without a
// foreign key to their account (#4572). No cascade and no `user.update` reaches
// them, so an "erased" person stayed readable in the invitation list, in a
// survey's invitees, as a guest of somebody's meeting — and a report
// subscription went on mailing them.
//
// One builder for every erasure that knows an address: an erased account (both
// modes), the real address behind a lead on a stand-in, and a contact who never
// had an account ("forget this person"). Matched on the address INSIDE one
// tenant, by the same rule as the company contact (`erasureScoped`,
// src/lib/companyContactErasure.ts): another tenant's row with the same address
// is that tenant's to erase.
//
// Delete or rewrite? A row that is nothing BUT the person goes. A row that is
// also the organisation's record (an accepted invitation, an answered survey, a
// decided review, a sent letter) stays with its dates and loses the person.
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { erasedAddress, erasureOrgId, erasureScoped, normalizeContactEmail } from '@/lib/companyContactErasure';
import { letterSnapshotErasureData } from '@/lib/prospectRetentionRule';

type Op = Prisma.PrismaPromise<unknown>;

export interface AddressSubject {
  address: string;
  /** The erased person's own tenant; null = the default org's (rule 2). */
  orgId: string | null;
  fallbackOrgId: string;
  /** The erased account's id, or `accountlessTombstoneId()`. */
  tombstoneId: string;
  /** The account, when there is one: also finds rows sent to an earlier address. */
  userId?: string;
}

/**
 * Pre-reads what the rewrite needs and returns the ops UNAWAITED, so each
 * caller runs them inside its own transaction — and builds them before it, while
 * the address still names the person.
 */
export async function addressErasureOps(s: AddressSubject, now = new Date()): Promise<Op[]> {
  const email = normalizeContactEmail(s.address);
  if (!email) return [];
  const { orgId, fallbackOrgId } = s;
  // The tables whose `orgId` is required: no unstamped row to include.
  const ownOrg = erasureOrgId(orgId, fallbackOrgId);
  const tombstone = erasedAddress(s.tombstoneId);

  const surveyWhere: Prisma.SurveyInvitationWhereInput = {
    OR: [erasureScoped({ email }, orgId, fallbackOrgId), ...(s.userId ? [{ userId: s.userId }] : [])],
  };
  const invitations = await prisma.surveyInvitation.findMany({
    where: surveyWhere,
    select: { id: true, respondedAt: true, expiresAt: true },
  });

  return [
    // An invitation nobody accepted is only the address (and a live link); an
    // accepted one is the inviter's record of when somebody joined. It gets the
    // tombstone address, never NULL: an address-less row reads as an open link.
    prisma.invitationToken.deleteMany({ where: erasureScoped({ email, used: false }, orgId, fallbackOrgId) }),
    prisma.invitationToken.updateMany({ where: erasureScoped({ email, used: true }, orgId, fallbackOrgId), data: { email: tombstone, label: null } }),
    // The invitee row carries the response rate, so it stays. One address per
    // ROW, because (survey, email, round) is unique and a person who changed
    // their address holds two rows of one round. An open one is closed, or the
    // reminder sweep would go on addressing it.
    prisma.surveyAnswer.updateMany({
      where: { response: { invitationId: { in: invitations.map((i) => i.id) } } },
      data: { text: null },
    }),
    ...invitations.map((i) =>
      prisma.surveyInvitation.update({
        where: { id: i.id },
        data: {
          email: erasedAddress(i.id),
          ...(i.respondedAt || i.expiresAt <= now ? {} : { expiresAt: now }),
        },
      }),
    ),
    // A meeting guest is a name and an address, nothing else.
    prisma.meetingGuest.deleteMany({ where: { email, meeting: meetingInTenant(s) } }),
    // Someone outside the app who receives a scheduled report by mail.
    prisma.reportSubscription.deleteMany({ where: erasureScoped({ recipientEmail: email }, orgId, fallbackOrgId) }),
    // The public partner form: a name, an address, a phone number.
    prisma.affiliateApplication.deleteMany({ where: { email, orgId: ownOrg } }),
    // An account-less reviewer of a document. The decision and its date are the
    // document's; an undecided step loses its link and can be sent to someone else.
    prisma.documentReview.updateMany({
      where: { reviewerEmail: email, orgId: ownOrg },
      data: { reviewerEmail: null, reviewToken: null, note: null },
    }),
    // The contact person of a referral source; the source stays.
    prisma.source.updateMany({ where: erasureScoped({ contactEmail: email }, orgId, fallbackOrgId), data: { contactEmail: null, contactName: null } }),
    ...(await letterSnapshotOps({ contactEmail: email }, orgId, fallbackOrgId)),
  ];
}

/**
 * The letters a company's contact was sent: the name and the postal block were
 * frozen onto the recipient row. Rewritten only where the frozen name is the
 * contact being erased — a letter to their predecessor is somebody else's.
 * Must be built before `Company.contactName` is cleared.
 */
export async function letterSnapshotOps(
  company: { contactEmail: string } | { id: { in: string[] } },
  orgId: string | null,
  fallbackOrgId: string,
): Promise<Op[]> {
  const companies = await prisma.company.findMany({
    where: erasureScoped({ ...company, contactName: { not: null } }, orgId, fallbackOrgId),
    select: { id: true, contactName: true },
  });
  return companies.flatMap((c) => {
    const theirs = { companyId: c.id, recipientName: c.contactName };
    return [
      // Not printed yet: no letter goes to somebody who was just forgotten.
      prisma.postCampaignRecipient.deleteMany({ where: { ...theirs, sentAt: null } }),
      prisma.postCampaignRecipient.updateMany({ where: theirs, data: letterSnapshotErasureData() }),
    ];
  });
}

/** `Meeting` has no org column: its tenant is its relation's, its project's, or its conversation's people's. */
function meetingInTenant(s: AddressSubject): Prisma.MeetingWhereInput {
  const org = erasureScoped({}, s.orgId, s.fallbackOrgId) as Prisma.MentorshipRelationWhereInput;
  const people = erasureScoped({}, s.orgId, s.fallbackOrgId) as Prisma.UserWhereInput;
  return {
    OR: [
      { relation: org },
      { relationId: null, project: org as Prisma.ProjectWhereInput },
      { relationId: null, projectId: null, conversation: { participants: { some: { user: people } } } },
    ],
  };
}
