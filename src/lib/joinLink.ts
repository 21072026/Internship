// The programme's sign-up link, /join/<organization slug> (docs/join-link.md):
// which organization a link opens, and why one opens nothing. The page, the
// password-policy lookup and /api/register all ask here, so a link that shows a
// form is a link that registers. SERVER-ONLY (Prisma, request headers).
import { prisma } from '@/lib/prisma';
import { defaultOrgId } from '@/lib/defaultOrg';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { referralUrlForOrg, resolveReferrer } from '@/lib/referral';
import { brandForOrg } from '@/lib/orgBrand';
import { clientBrandOf } from '@/lib/hostBrand';
import { hostVertical } from '@/lib/hostVertical';
import { isEligible } from '@/lib/eligibility';
import { isOrgEnforcingSso } from '@/lib/ssoEnforcement';
import { resolveSetting } from '@/lib/settingsResolver';
import { toVerticalKey, verticalHasCapability } from '@/lib/verticals';
import type { ClientBrand } from '@/lib/brandRule';

/** What keeps the link shut whatever the switch says; the admin's card names it. */
export type JoinLinkBlock = 'sso' | 'eligibility';

const ORG = { id: true, slug: true, name: true, brandName: true, vertical: true, archivedAt: true } as const;

/**
 * An organization that can have a link at all: a live programme other than the
 * default one, whose door is /auth/register itself.
 */
function canHaveLink(org: { slug: string; vertical: string; archivedAt: Date | null }): boolean {
  return org.slug !== 'default' && !org.archivedAt && verticalHasCapability(toVerticalKey(org.vertical), 'mentorship');
}

async function blockOf(orgId: string): Promise<JoinLinkBlock | null> {
  // Accounts come from the identity provider there, never from a password form.
  if (await isOrgEnforcingSso(orgId)) return 'sso';
  // The form asks for nothing an eligibility rule could judge, so where rules
  // refuse an empty profile the way in is an application or an invitation.
  if (!(await isEligible({ orgId, profile: {} })).ok) return 'eligibility';
  return null;
}

/** The organization a link registers into, or null: unknown, off, shut and other-world links are told apart nowhere. */
export async function openJoinLink(slug: string | null | undefined): Promise<{ orgId: string; slug: string; name: string; brand: ClientBrand | null } | null> {
  if (!slug || slug.length > 100) return null;
  const org = await prisma.organization.findUnique({ where: { slug }, select: ORG });
  if (!org || !canHaveLink(org) || toVerticalKey(org.vertical) !== (await hostVertical())) return null;
  if (!(await resolveSetting('joinLink', { orgId: org.id }))) return null;
  if (await blockOf(org.id)) return null;
  return { orgId: org.id, slug: org.slug, name: org.brandName?.trim() || org.name, brand: clientBrandOf(await brandForOrg(org.id)) };
}

/**
 * Where a member's personal referral link (#51) leads. `/auth/register` signs up
 * into the default organization, so a member of any other one shares its sign-up
 * link instead, and has nothing to share while that is closed.
 */
export async function memberReferralUrl(code: string, orgId: string | null): Promise<string | null> {
  if (!orgId || orgId === (await defaultOrgId())) return referralUrlForOrg(code, orgId);
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { slug: true, vertical: true } });
  if (!org || !verticalHasCapability(toVerticalKey(org.vertical), 'mentorship')) return referralUrlForOrg(code, orgId);
  const open = await openJoinLink(org.slug);
  return open ? `${await appOriginForOrg(orgId)}/join/${open.slug}?ref=${code}` : null;
}

/** For `/auth/register?ref=`: the path a link of another organization's member belongs to, null when it is in the right place. */
export async function referralDetour(code: string): Promise<string | null> {
  const owner = await resolveReferrer(code, await hostVertical());
  if (!owner?.orgId || owner.orgId === (await defaultOrgId())) return null;
  const org = await prisma.organization.findUnique({ where: { id: owner.orgId }, select: { slug: true, vertical: true } });
  if (!org || !verticalHasCapability(toVerticalKey(org.vertical), 'mentorship')) return null;
  const open = await openJoinLink(org.slug);
  // `-` is no organization's slug: the closed-link page, without naming one.
  return open ? `/join/${open.slug}?ref=${encodeURIComponent(code)}` : '/join/-';
}

/** The same facts for the organization's own admins. */
export async function joinLinkState(orgId: string): Promise<{ slug: string; on: boolean; approval: boolean; blocked: JoinLinkBlock | null } | null> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: ORG });
  if (!org || !canHaveLink(org)) return null;
  const [on, registration, blocked] = await Promise.all([
    resolveSetting('joinLink', { orgId }),
    resolveSetting('selfRegistration', { orgId }),
    blockOf(orgId),
  ]);
  return { slug: org.slug, on: Boolean(on), approval: registration === 'manual', blocked };
}
