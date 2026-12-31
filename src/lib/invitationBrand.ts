import { prisma } from '@/lib/prisma';
import { brandForOrg } from '@/lib/orgBrand';
import { clientBrandOf } from '@/lib/hostBrand';
import { hostVertical } from '@/lib/hostVertical';
import { worldOfOrg } from '@/lib/userWorld';
import { approvedApplicationWhere } from '@/lib/approvedMentorApplication';
import type { ClientBrand } from '@/lib/brandRule';
import type { Role } from '@prisma/client';

// The brand an invitation's landing wears (#1663, docs/white-label.md): the
// inviting organization's, for a LIVE invitation of this host's world. `'dead'` for
// everything else — no token, an unknown, used, revoked or expired one, and one
// of the other world, which /api/register refuses exactly like an unknown token
// (docs/worlds.md) — so the page renders the request's own brand and a token's
// existence is never told apart from its absence.
//
// Looked up BY TOKEN with no tenant context bound, like /api/register and
// /api/invite/opened: the visitor has no session, and the token is the only
// thing they hold. What leaves this function is what the invitation mail already
// told its holder: who invites, as which role, and whether the invitation is
// bound to an address (never the address itself). A database error is the
// default brand: a public page must render.
//
// SERVER-ONLY (Prisma, request headers).
export interface InvitationLanding {
  /** Null when the organization has no brand of its own: the request's stays. */
  brand: ClientBrand | null;
  /** Who invites: the organization's brand name, else its own name. */
  inviter: string;
  role: Role;
  /** The invitation names an address, so the form must be sent with that one. */
  boundToEmail: boolean;
  /** The company a COMPANY invitation opens; null for every other role. */
  company: string | null;
  /**
   * The name its holder typed before: in the employer sign-up (nobody invited
   * them) or in the mentor application this invitation answers.
   */
  registrant: string | null;
}

/**
 * `'dead'` = /api/register would refuse this token: unknown, used, expired,
 * revoked, of the other world, or for a company that is gone. One answer for all
 * of them, so the page can say so before the form is filled in and still tells
 * nothing about a token.
 */
export async function invitationLanding(token: string | null | undefined): Promise<InvitationLanding | 'dead' | null> {
  if (!token) return null;
  if (token.length > 200) return 'dead';
  try {
    const invitation = await prisma.invitationToken.findUnique({
      where: { token },
      select: { orgId: true, used: true, revokedAt: true, expiresAt: true, role: true, email: true, companyId: true, invitedById: true },
    });
    if (!invitation || invitation.used || invitation.revokedAt || invitation.expiresAt <= new Date()) return 'dead';
    if ((await worldOfOrg(invitation.orgId)) !== (await hostVertical())) return 'dead';
    // A row from before invitations carried an org still registers; it has no brand to wear.
    if (!invitation.orgId) return null;
    const resolved = await brandForOrg(invitation.orgId);
    const org = await prisma.organization.findUnique({
      where: { id: invitation.orgId },
      select: { name: true, slug: true, brandName: true },
    });
    // The default organization's row is named "Default Organization"; its people
    // know it by the product's name.
    const inviter = org?.brandName?.trim() || (org && org.slug !== 'default' ? org.name : resolved.productName);
    const company = invitation.role === 'COMPANY' && invitation.companyId
      ? await prisma.company.findFirst({ where: { id: invitation.companyId, orgId: invitation.orgId }, select: { name: true, contactName: true, contactEmail: true } })
      : null;
    if (invitation.role === 'COMPANY' && !company && !(await companyExists(invitation.companyId))) return 'dead';
    // No inviter and the company's own contact address: the employer sign-up (companyProvisioning.ts).
    const registrant = !invitation.invitedById && invitation.email && company?.contactEmail === invitation.email ? company.contactName
      : invitation.role === 'MENTOR' && invitation.email ? await applicantName(invitation.email, invitation.orgId) : null;
    return { brand: clientBrandOf(resolved), inviter, role: invitation.role, boundToEmail: Boolean(invitation.email), company: company?.name ?? null, registrant };
  } catch {
    return null;
  }
}

async function applicantName(email: string, orgId: string): Promise<string | null> {
  const application = await prisma.mentorApplication.findFirst({
    where: await approvedApplicationWhere(email, orgId),
    orderBy: { decidedAt: 'desc' },
    select: { fullName: true },
  });
  return application?.fullName ?? null;
}

// The same question /api/register asks: does the company still exist at all.
async function companyExists(id: string | null): Promise<boolean> {
  return !!id && (await prisma.company.count({ where: { id } })) > 0;
}
