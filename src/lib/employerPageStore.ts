// The public employer page (#1867) — the Prisma half: the slug assignment and
// the one read the page and its API share. Server-only.

import { shownLogoUrl } from '@/lib/logoUrl';
import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { EMPLOYER_SLUG_MAX, employerSlugBase, employerSlugCandidate, isEmployerSlug, isPublicEmployer } from '@/lib/employerPage';
import { requestHostHeader, resolvePublicInquiryTarget } from '@/lib/publicHostOrg';
import { configuredOrigin, isServedHost } from '@/lib/servedHosts';
import { verifiedTenantHosts } from '@/lib/hostOrg';
import { matchesSearch } from '@/lib/searchText';
import { skillsOf } from '@/lib/portalJobView';
import { kebabSlug } from '@/lib/transliterate';
import { isUniqueViolation } from '@/lib/prismaErrors';

/**
 * Give a company its slug the first time its profile is published. A company
 * that already has one keeps it — a public URL that moves is a broken link.
 * Unique per tenant (`@@unique([orgId, slug])`); a taken name gets `-2`, `-3`…
 * and a concurrent publisher who wins the same candidate makes us try the next.
 */
export async function ensureEmployerSlug(company: { id: string; orgId: string | null; name: string; slug: string | null }): Promise<string | null> {
  if (company.slug) return company.slug;
  if (!company.orgId) return null;
  const base = employerSlugBase(kebabSlug(company.name, EMPLOYER_SLUG_MAX));
  for (let n = 1; n <= 50; n++) {
    const candidate = employerSlugCandidate(base, n);
    const taken = await prisma.company.findFirst({ where: { orgId: company.orgId, slug: candidate }, select: { id: true } });
    if (taken) continue;
    try {
      // Guarded on `slug: null`, so a slug set meanwhile is never overwritten.
      const set = await prisma.company.updateMany({ where: { id: company.id, slug: null }, data: { slug: candidate } });
      if (set.count === 1) return candidate;
      const now = await prisma.company.findUnique({ where: { id: company.id }, select: { slug: true } });
      return now?.slug ?? null;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  return null;
}

/** The tenant whose employers the request's host shows: internship hosts only. */
export async function employerOrgId(headers: Headers): Promise<string | null> {
  const target = await resolvePublicInquiryTarget(requestHostHeader(headers));
  return target.open && target.vertical === 'INTERNSHIP' ? (target.orgId ?? null) : null;
}

/**
 * Where a signed-in member of `orgId` can meet the tenant's employer pages
 * (#4611). `origin`: what to put before a page's path, '' on the host of this
 * request, the tenant's own domain once it is proven, null while no link works.
 * `anywhere`: here or on the tenant's own address, proven or not. A tenant
 * without an address of its own has no public pages at all; offering to publish
 * one is a dead end.
 */
export async function employerPagesFor(headers: Headers, orgId: string | null | undefined): Promise<{ origin: string | null; anywhere: boolean }> {
  if (!orgId) return { origin: null, anywhere: false };
  if ((await employerOrgId(headers)) === orgId) return { origin: '', anywhere: true };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { publicHost: true, slug: true, vertical: true } });
  const host = org?.vertical === 'INTERNSHIP' ? org.publicHost : null;
  const proven = !!host && (isServedHost(host) || (await verifiedTenantHosts(host)).has(host));
  return {
    origin: proven ? `${new URL(configuredOrigin()).protocol}//${host}` : null,
    anywhere: !!org?.publicHost || org?.slug === 'default',
  };
}

/** The published employer pages of one tenant, for the sitemap: the page's own rule. */
export function listPublicEmployers(orgId: string): Promise<{ slug: string | null; updatedAt: Date }[]> {
  return prisma.company.findMany({
    where: { orgId, slug: { not: null }, isPublicProfile: true, verificationStatus: 'VERIFIED' },
    orderBy: { updatedAt: 'desc' },
    select: { slug: true, updatedAt: true },
    take: 5000,
  });
}

export interface PublicEmployer {
  name: string;
  logoUrl: string | null;
  about: string | null;
  industry: string | null;
  size: string | null;
  websiteUrl: string | null;
  /** The company opened its roles to readers without an account (#4565). */
  publicRoles: boolean;
  roles: { id: string; title: string; city: string | null; workMode: string | null; startDate: string | null }[];
}

/**
 * The employer at `slug` in `orgId`, or null when it may not be shown. The
 * select is the whole public surface: no contact e-mail, no address, no quota,
 * no internal description. Roles are the job board's own visibility rule:
 * OPEN with a seat still free.
 */
export async function loadPublicEmployer(orgId: string, slug: string): Promise<PublicEmployer | null> {
  if (!isEmployerSlug(slug)) return null;
  const company = await prisma.company.findFirst({
    where: { orgId, slug, isPublicProfile: true, verificationStatus: 'VERIFIED' },
    select: {
      id: true, name: true, logoUrl: true, about: true, industry: true, size: true, websiteUrl: true,
      slug: true, isPublicProfile: true, publicRoles: true, verificationStatus: true,
    },
  });
  if (!company || !isPublicEmployer(company)) return null;
  const roles = await prisma.requisition.findMany({
    where: { orgId, companyId: company.id, status: 'OPEN', filled: { lt: prisma.requisition.fields.openings } },
    select: { id: true, title: true, city: true, workMode: true, startDate: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: 50,
  });
  return {
    name: company.name,
    logoUrl: shownLogoUrl(company.logoUrl),
    about: company.about,
    industry: company.industry,
    size: company.size,
    websiteUrl: company.websiteUrl,
    publicRoles: company.publicRoles,
    roles: roles.map((r) => ({ ...r, startDate: r.startDate?.toISOString() ?? null })),
  };
}

export interface PublicRole {
  id: string;
  title: string;
  description: string | null;
  city: string | null;
  workMode: string | null;
  startDate: string | null;
  createdAt: string;
  skills: string[];
  employer: { name: string; logoUrl: string | null; country: string | null; websiteUrl: string | null };
}

/** The employer page's own rule plus the company's `publicRoles` choice (#4565): anything else is null, a 404. */
const publicRolesWhere = (orgId: string) => ({
  orgId,
  status: 'OPEN',
  sampleData: false,
  filled: { lt: prisma.requisition.fields.openings },
  company: { orgId, isPublicProfile: true, publicRoles: true, verificationStatus: 'VERIFIED' as const, slug: { not: null } },
});

export async function loadPublicRole(orgId: string, slug: string, id: string): Promise<PublicRole | null> {
  if (!isEmployerSlug(slug)) return null;
  const where = publicRolesWhere(orgId);
  const role = await prisma.requisition.findFirst({
    where: { ...where, orgId, id, company: { ...where.company, slug } },
    select: {
      id: true, title: true, description: true, city: true, workMode: true, startDate: true, createdAt: true, requiredSkills: true,
      company: { select: { name: true, logoUrl: true, country: true, websiteUrl: true } },
    },
  });
  if (!role) return null;
  const { company, requiredSkills, ...facts } = role;
  return {
    ...facts,
    startDate: role.startDate?.toISOString() ?? null,
    createdAt: role.createdAt.toISOString(),
    skills: skillsOf(requiredSkills),
    employer: { ...company, logoUrl: shownLogoUrl(company.logoUrl) },
  };
}

/** Every publicly readable role of one tenant, for the sitemap. */
export async function listPublicRoles(orgId: string): Promise<{ path: string; updatedAt: Date }[]> {
  const roles = await prisma.requisition.findMany({
    where: { ...publicRolesWhere(orgId), orgId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, updatedAt: true, company: { select: { slug: true } } },
    take: 5000,
  });
  return roles.map((r) => ({ path: `/employers/${r.company.slug}/jobs/${r.id}`, updatedAt: r.updatedAt }));
}

export interface EmployerDirectory {
  employers: { slug: string; name: string; logoUrl: string | null; industry: string | null; openRoles: number }[];
  roles: { path: string; title: string; company: string; city: string | null; workMode: string | null }[];
  /** Every role on the list, and how many of them match the search; `roles` holds the first of those. */
  total: number;
  matching: number;
}

const DIRECTORY_ROLES_SHOWN = 100;

// `publicRoles` too: publishing only the page promised "linked from your roles", not a place in a list.
const directoryWhere = (orgId: string) => ({ orgId, sampleData: false, slug: { not: null }, isPublicProfile: true, publicRoles: true, verificationStatus: 'VERIFIED' as const });

/** Is there anything to list at /employers? Otherwise the address stays a 404. */
export async function hasEmployerDirectory(orgId: string | null): Promise<boolean> {
  return !!orgId && !!(await prisma.company.findFirst({ where: { ...directoryWhere(orgId), orgId }, select: { id: true } }));
}

/** The same question for the footer of whatever page this request is for. No answer is no link, never a page that fails. */
export async function hasPublicEmployers(): Promise<boolean> {
  const h = await headers();
  try {
    return await hasEmployerDirectory(await employerOrgId(h));
  } catch {
    return false;
  }
}

/**
 * /employers: the companies of one tenant that opened their page AND their roles
 * to readers without an account, on one page. `query` narrows the roles by title,
 * company, place or skill.
 */
export async function loadEmployerDirectory(orgId: string, query = ''): Promise<EmployerDirectory> {
  const [companies, roles] = await Promise.all([
    prisma.company.findMany({
      where: { ...directoryWhere(orgId), orgId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        slug: true, name: true, logoUrl: true, industry: true,
        _count: { select: { requisitions: { where: { status: 'OPEN', filled: { lt: prisma.requisition.fields.openings } } } } },
      },
      take: 200,
    }),
    prisma.requisition.findMany({
      where: { ...publicRolesWhere(orgId), orgId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true, title: true, city: true, workMode: true, requiredSkills: true, company: { select: { name: true, slug: true } } },
      take: 1000,
    }),
  ]);
  const found = roles.filter((r) => matchesSearch(query, [r.title, r.company.name, r.city, r.workMode, ...skillsOf(r.requiredSkills)]));
  return {
    total: roles.length,
    matching: found.length,
    employers: companies.map(({ slug, logoUrl, _count, ...c }) => ({ ...c, slug: slug!, logoUrl: shownLogoUrl(logoUrl), openRoles: _count.requisitions })),
    roles: found.slice(0, DIRECTORY_ROLES_SHOWN).map(({ id, company, title, city, workMode }) => ({
      title, city, workMode, company: company.name, path: `/employers/${company.slug}/jobs/${id}`,
    })),
  };
}
