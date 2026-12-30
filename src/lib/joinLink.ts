// The programme's sign-up link, /join/<organization slug> (docs/join-link.md):
// which organization a link opens, and why one opens nothing. The page, the
// password-policy lookup and /api/register all ask here, so a link that shows a
// form is a link that registers. SERVER-ONLY (Prisma, request headers).
import { prisma } from '@/lib/prisma';
import { defaultOrgId } from '@/lib/defaultOrg';
import { resolveOrgFromHost } from '@/lib/hostOrg';
import { isServedHost } from '@/lib/servedHosts';
import { logger } from '@/lib/logger';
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

/**
 * The programme a visitor without an account means on this host: the default
 * organization on ours, the tenant on its own verified domain, null where that
 * tenant runs no programme.
 */
export async function programmeForHost(hostHeader: string | null | undefined): Promise<{ id: string; slug: string; ours: boolean } | null> {
  const home = await defaultOrgId();
  const org = !hostHeader || isServedHost(hostHeader) ? null : await resolveOrgFromHost(hostHeader);
  if (!org || org.id === home) return { id: home, slug: 'default', ours: true };
  const row = await prisma.organization.findUnique({ where: { id: org.id }, select: ORG });
  return row && canHaveLink(row) ? { id: row.id, slug: row.slug, ours: false } : null;
}

/**
 * Where somebody without an invitation signs up on this host: `/auth/register` on
 * ours, the organization's own link on a tenant's verified domain, null there
 * while that link is closed. The form behind `/auth/register` opens accounts in
 * the default organization, which is never what a tenant's domain stands for.
 */
export async function signUpDoorForHost(hostHeader: string | null | undefined): Promise<string | null> {
  if (!hostHeader || isServedHost(hostHeader)) return '/auth/register';
  try {
    const programme = await programmeForHost(hostHeader);
    if (programme?.ours) return '/auth/register';
    return programme && (await openJoinLink(programme.slug)) ? `/join/${programme.slug}` : null;
  } catch (e) {
    logger.warning('join_link.host_lookup_failed', { error: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** The same for a public record (a mentor's profile, a project, a role): the way into ITS organization, wherever it is read. */
export async function signUpDoorForOrg(orgId: string | null | undefined): Promise<string | null> {
  if (!orgId || orgId === (await defaultOrgId())) return '/auth/register';
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { slug: true } });
  const open = await openJoinLink(org?.slug);
  return open ? `/join/${open.slug}` : null;
}

/** The page of every link that is not open: `-` is no organization's slug. */
export const CLOSED_JOIN_PATH = '/join/-';

/** For `/auth/register?ref=`: the path a link of another organization's member belongs to, null when it is in the right place. */
export async function referralDetour(code: string): Promise<string | null> {
  const owner = await resolveReferrer(code, await hostVertical());
  if (!owner?.orgId || owner.orgId === (await defaultOrgId())) return null;
  const org = await prisma.organization.findUnique({ where: { id: owner.orgId }, select: { slug: true, vertical: true } });
  if (!org || !verticalHasCapability(toVerticalKey(org.vertical), 'mentorship')) return null;
  const open = await openJoinLink(org.slug);
  return open ? `/join/${open.slug}?ref=${encodeURIComponent(code)}` : CLOSED_JOIN_PATH;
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
