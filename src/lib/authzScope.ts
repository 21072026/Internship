import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { defaultOrgId } from '@/lib/defaultOrg';
import { orgWhere, withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { adminTierFor, type AdminTier, type ScopeGrant } from '@/lib/authzRule';
import { grantRelationTerms } from '@/lib/programScopeRule';

/**
 * Fail-closed data scoping (#814 / #831 / #849).
 *
 * The API routes used to scope with "if I recognise the role, filter it" —
 * an `if/else if` chain with no final `else`. Any role the chain didn't name
 * (COMPANY, SOURCE, and every role added later) fell through with an empty
 * `where` and got ADMIN visibility. `scopeForRole()` inverts that: every role
 * needs an entry, a role without one yields `null`, and the caller answers 403.
 *
 * Adding a role to `Role` in schema.prisma without adding it to the builders
 * below now costs that role its access — it never silently grants it.
 *
 *     const scope = await scopeForRole(session.user, 'relation');
 *     if (!scope) {
 *       await logScopeDenial(session.user, 'GET /api/thing');
 *       return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
 *     }
 */

/** Sentinel that can never match a cuid, used to force an empty result set. */
export const NO_MATCH = '__none__';

export interface ScopeUser {
  id: string;
  role: string;
  email?: string | null;
  companyId?: string | null;
  /**
   * The caller's org (the session's `orgId`). Every scope below is narrowed to
   * it at the root — see `scopeForRole`. Missing/null reads as the DEFAULT org,
   * never as "every tenant" (the tenantFilter.ts rule).
   */
  orgId?: string | null;
  /**
   * An ADMIN's tier and scope grants (#1577) — filled in LIVE by
   * `scopeForRole` (never trusted from the session), read by the ADMIN
   * builders below. A missing tier on an ADMIN reads as ORG_ADMIN, the rule of
   * `adminTierFor()`.
   */
  adminLevel?: string | null;
  grants?: readonly ScopeGrant[];
}

/** The `where` shape each scoped resource expects. */
export interface ScopeMap {
  /** MentorshipRelation itself, and anything reached through it (interaction logs). */
  relation: Prisma.MentorshipRelationWhereInput;
  project: Prisma.ProjectWhereInput;
  /**
   * Company — the partner-company record of INTERNSHIP and the account master
   * of the MARKETING vertical (#2396/#2430). Decided in
   * `docs/role-access-matrix.md` § "MARKETING dikeyi"; keep the two in step.
   */
  company: Prisma.CompanyWhereInput;
}

export type ScopedResource = keyof ScopeMap;

/**
 * The source a SOURCE user represents. Mirrors `/api/source/mentees` — a SOURCE
 * account with no `sourceId` legitimately owns nothing, so it must see nothing.
 */
export async function sourceIdForUser(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { sourceId: true, role: true },
  });
  return u?.role === 'SOURCE' ? u.sourceId : null;
}

/**
 * Program-scoped delegated admin (#1577, docs/role-access-matrix.md § Program
 * scope). WHICH of the tenant's rows an ADMIN reads depends on its tier:
 *   ORG_ADMIN and OBSERVER — the whole tenant (OBSERVER reads everything and
 *     writes nothing; its grants are not read, authzRule.ts);
 *   PROGRAM_ADMIN — only what its AdminScopeGrant rows name: a cohort, a
 *     company, or both (a grant naming both narrows to both). ZERO grants is
 *     NO_MATCH, never `{}` — fail-closed, like every builder here.
 * A relation with no cohort is outside every cohort grant, deliberately: it is
 * why assigning a cohort matters.
 */
const NOT_AN_ADMIN = '__not_an_admin__';

function adminTier(u: ScopeUser): AdminTier | null {
  return adminTierFor('ADMIN', u.adminLevel ?? null);
}

function ownGrants(u: ScopeUser) {
  return (u.grants ?? []).filter((g) => g.orgId === u.orgId);
}

function programRelationScope(u: ScopeUser): Prisma.MentorshipRelationWhereInput {
  const terms = grantRelationTerms(ownGrants(u));
  return terms.length ? { OR: terms } : { id: NO_MATCH };
}

/**
 * One builder per role, per resource. They say WHICH rows of the tenant a role
 * may read; `{}` means "the whole tenant" (ADMIN). They never say which tenant:
 * that is added once, at the root, by `scopeForRole`. A missing key means "no
 * scope defined" and denies the role.
 */
const BUILDERS: {
  [K in ScopedResource]: Partial<Record<string, (user: ScopeUser) => Promise<ScopeMap[K]>>>;
} = {
  relation: {
    // An ORG_ADMIN / OBSERVER sees the whole tenant — the TENANT, not the
    // database: `scopeForRole` adds the org conjunct (#2542 follow-up). A
    // PROGRAM_ADMIN sees its granted cohorts / companies only (#1577).
    ADMIN: async (u) => {
      const tier = adminTier(u);
      if (tier === 'PROGRAM_ADMIN') return programRelationScope(u);
      return tier ? {} : { id: NO_MATCH };
    },
    // Both sides, for both roles (#1141): the same person can mentor one relation
    // and be mentored in another, and either way the relation is their own. This
    // widens reads only — every caller of `scopeForRole` is a GET — and only ever
    // to rows the user is personally named in, so it grants no one anybody else's
    // mentorship.
    // …except a sales dispatcher (#3656, src/lib/salesDispatcher.ts): the whole
    // tenant's sales book, like an ORG_ADMIN — `scopeForRole` still adds the org.
    // Dynamic import: salesDispatcher is server-only, and this module is unit-tested
    // under plain Node, where a static server-only import throws at load.
    MENTOR: async (u) => ((await (await import('@/lib/salesDispatcher')).isSalesDispatcher(u.id)) ? {} : { OR: [{ mentorId: u.id }, { menteeId: u.id }] }),
    MENTEE: async (u) => ({ OR: [{ menteeId: u.id }, { mentorId: u.id }] }),
    // Read-only: only relations linked to this company.
    COMPANY: async (u) => ({ companyId: u.companyId ?? NO_MATCH }),
    // Only the mentees this source referred.
    SOURCE: async (u) => ({ mentee: { sourceId: (await sourceIdForUser(u.id)) ?? NO_MATCH } }),
  },
  project: {
    // A PROGRAM_ADMIN: the projects of the relations it may read (#1577).
    ADMIN: async (u) => {
      const tier = adminTier(u);
      if (tier === 'PROGRAM_ADMIN') {
        const rel = programRelationScope(u);
        return 'id' in rel ? { id: NO_MATCH } : { relations: { some: rel } };
      }
      return tier ? {} : { id: NO_MATCH };
    },
    // Mentors see projects they own OR are members of (#617/#619).
    MENTOR: async (u) => ({
      OR: [{ ownerUserId: u.id }, { members: { some: { userId: u.id } } }],
    }),
    // The public showcase, plus every project this mentee actually works on —
    // a private project they were added to used to be invisible to them (#51).
    // `ownerUserId` is listed first because a mentee can OWN a project now
    // (#2270, and admin-assigned since #1222): without it, an owner's own
    // private project is visible only for as long as their OWNER ProjectMember
    // row exists, so a seeder, a backfill or a member removal would leave them
    // able to edit a project by id that their list refuses to show.
    MENTEE: async (u) => ({
      OR: [
        { ownerUserId: u.id },
        { isPublic: true },
        { members: { some: { userId: u.id } } },
        { relations: { some: { menteeId: u.id } } },
      ],
    }),
    COMPANY: async (u) => ({ ownerCompanyId: u.companyId ?? NO_MATCH }),
    // A source has no project workflow of its own; it used to fall through and
    // read every project, private ones included. Limited to the public
    // showcase, same as a mentee.
    SOURCE: async () => ({ isPublic: true }),
  },
  // Company rows carry `contactEmail`, `address` and — in the MARKETING
  // vertical — the whole customer book. Until #2431 `GET /api/companies` was
  // guarded by `if (!session)` alone, so every signed-in role read every
  // company in the tenant. Two roles deliberately have NO builder here (→ 403):
  //
  //   MENTEE — in INTERNSHIP the mentee reaches "their" company through the
  //            relation (`/api/mentorship`, whose payload includes it); in
  //            MARKETING the MENTEE row is the lead contact, a *record*, not an
  //            operator. No shipped screen calls `/api/companies` as a mentee
  //            (the only non-admin caller, `ProjectForm`, fetches it behind
  //            `showOwnerPicker={isAdmin}`), so a builder would be a grant with
  //            no consumer.
  //   SOURCE — refers candidates; a partner institution has no business with
  //            the customer book at all, and no screen asks for it.
  //
  // `{ id: NO_MATCH }` (200 + empty list) was the alternative for both. 403 is
  // the deliberate choice: an empty list reads as "there are no companies",
  // a 403 reads as "not yours to ask" — and `logScopeDenial` then makes a
  // client that starts asking visible in the activity log instead of silently
  // receiving `[]`.
  company: {
    // Admins see the whole tenant by design — `{}` here, and `scopeForRole`
    // adds WHICH tenant (a MARKETING admin read the INTERNSHIP account book
    // through every caller that forgot its own `tenantWhere`). A PROGRAM_ADMIN
    // (#1577): a granted company, or a company reached through a relation of
    // a granted cohort.
    ADMIN: async (u) => {
      const tier = adminTier(u);
      if (tier === 'PROGRAM_ADMIN') {
        const terms: Prisma.CompanyWhereInput[] = [];
        for (const g of ownGrants(u)) {
          if (g.companyId) terms.push({ id: g.companyId });
          else if (g.cohortId) terms.push({ mentorships: { some: { cohortId: g.cohortId } } });
        }
        return terms.length ? { OR: terms } : { id: NO_MATCH };
      }
      return tier ? {} : { id: NO_MATCH };
    },
    // Companies reachable through a relation the mentor is personally named
    // in — both sides, mirroring the `relation` builder above (#1141): the same
    // person can mentor one relation and be mentored in another, and a company
    // reached through a relation of theirs is theirs to read. Never "companies
    // I might want to place someone at".
    MENTOR: async (u) => ({
      mentorships: { some: { OR: [{ mentorId: u.id }, { menteeId: u.id }] } },
    }),
    // Only its own account. An unassigned COMPANY user sees nothing, not
    // everything — same sentinel rule as the `relation` builder.
    COMPANY: async (u) => ({ id: u.companyId ?? NO_MATCH }),
  },
};

/**
 * A server-rendered admin page's program scope (#1577): the live grants of a
 * PROGRAM_ADMIN (the caller narrows with src/lib/programScopeRule.ts), or null
 * for everyone the page already reads the whole tenant for. Read LIVE, like
 * `scopeForRole` — the session's tier is presentation only. An ADMIN row that
 * is gone, no longer an ADMIN or carries an unknown tier gets an empty list:
 * reach nothing.
 */
export async function programGrantsFor(user: { id: string; role: string; orgId?: string | null }): Promise<ScopeGrant[] | null> {
  if (user.role !== 'ADMIN') return null;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { role: true, adminLevel: true, orgId: true } });
  // A caller that only knows who it is (no org at hand) is scoped to its own org.
  const orgId = user.orgId || row?.orgId || (await defaultOrgId());
  if (row?.role !== 'ADMIN') return [];
  const tier = adminTierFor('ADMIN', row.adminLevel);
  if (tier === null) return []; // an unknown tier value reaches nothing
  if (tier !== 'PROGRAM_ADMIN') return null;
  return prisma.adminScopeGrant.findMany({ where: { userId: user.id, orgId }, select: { orgId: true, cohortId: true, companyId: true } });
}

/** The names of what a PROGRAM_ADMIN was granted, for the line on their pages. */
export async function adminScopeNames(user: { id: string; orgId?: string | null }): Promise<string[]> {
  const rows = await prisma.adminScopeGrant.findMany({
    where: { userId: user.id, orgId: user.orgId || (await defaultOrgId()) },
    select: { cohort: { select: { name: true } }, company: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => [r.cohort?.name, r.company?.name].filter(Boolean).join(' · ')).filter(Boolean);
}

/**
 * The `where` fragment this user may read for `resource`, or `null` when the
 * role has no defined scope — which the caller must turn into a 403.
 */
export async function scopeForRole<K extends ScopedResource>(
  user: ScopeUser,
  resource: K
): Promise<ScopeMap[K] | null> {
  // An ADMIN's tier and grants, read LIVE (#1577) — the session's copy is
  // presentation only, and a tier change must narrow the very next request.
  const orgId = user.orgId || (await defaultOrgId());
  let scoped: ScopeUser = user;
  if (user.role === 'ADMIN') {
    const [row, grants] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { role: true, adminLevel: true } }),
      prisma.adminScopeGrant.findMany({ where: { userId: user.id, orgId }, select: { orgId: true, cohortId: true, companyId: true } }),
    ]);
    // A row that is no longer an ADMIN (or is gone) reads as an unknown tier —
    // NO_MATCH — rather than as the empty column's ORG_ADMIN.
    scoped = { ...user, orgId, adminLevel: row?.role === 'ADMIN' ? row.adminLevel : NOT_AN_ADMIN, grants };
  }
  const scope = await roleScope(scoped, resource);
  if (!scope) return null;
  // The tenant, at the root (#2542 follow-up). The ADMIN builders used to be
  // the whole answer — `{}`, "admins see the whole tenant" — which with
  // MT_ENFORCE_ISOLATION off (every deployment) meant EVERY tenant: a MARKETING
  // admin's `GET /api/mentorship` listed the INTERNSHIP tenant's relations and
  // mentee e-mails. Adding the org here, once, covers every caller and every
  // role; a caller that also ANDs `tenantWhere(session)` gets the same filter
  // twice, which is harmless.
  return scopeInTenant(scope, await orgWhere(orgId));
}

/**
 * The role half of `scopeForRole` alone — which of the tenant's rows a role
 * may read, without the tenant. Pure (no database), so the per-role matrix is
 * unit-testable; route code calls `scopeForRole`, never this.
 */
export async function roleScope<K extends ScopedResource>(
  user: ScopeUser,
  resource: K
): Promise<ScopeMap[K] | null> {
  const build = BUILDERS[resource][user.role];
  if (!build) return null;
  return (await build(user)) as ScopeMap[K];
}

/**
 * A role scope narrowed to one tenant, as a conjunct (`withinTenant`), so the
 * tenant's own `OR` (default org + NULL rows) can never merge with a role
 * scope's `OR`. Pure; exported for the unit test.
 */
export function scopeInTenant<W extends object>(scope: W, tenant: TenantWhere): W {
  return withinTenant(scope, tenant);
}

/** Audit a denial so an unscoped role showing up in production is visible. */
export async function logScopeDenial(user: ScopeUser, resource: string): Promise<void> {
  await logActivity({
    action: 'authz.scope_denied',
    level: 'warning',
    actorId: user.id,
    actorEmail: user.email ?? null,
    targetType: 'route',
    targetId: resource,
    detail: `No scope defined for role ${user.role}`,
  });
}

/**
 * Compose a scope with request filters so the scope is a **conjunct** (#2288).
 *
 * `GET /api/mentorship` used to spread the scope into the `where` and then set
 * `where.OR = [...search terms...]`. The MENTOR and MENTEE scopes above are
 * *themselves* expressed as `OR` (both sides of the relation, #1141), so that
 * assignment did not narrow the scope — it REPLACED it, and any authenticated
 * mentor or mentee could read every relation in the database by adding
 * `?search=`. COMPANY and SOURCE survived only because their scopes happen to
 * use different keys, which is the tell that the bug belongs to the shape of
 * the composition and not to one route.
 *
 * So the composition lives here, next to the builders whose shape it has to
 * survive: `AND` is the one key a scope builder will never produce, and a later
 * filter lands in its own array element instead of on top of the scope.
 *
 *     const where = andScope<Prisma.MentorshipRelationWhereInput>(
 *       scope,
 *       status ? { status } : undefined,
 *       search ? { OR: [...] } : undefined,
 *     );
 *
 * Empty and absent terms are dropped, so a no-filter request keeps the exact
 * `where` it had before and the result is never `AND: []` (which Prisma reads
 * as "match nothing" on some versions — a fail-closed shape, but one that would
 * silently empty every unfiltered list).
 */
export function andScope<W extends object>(
  scope: W,
  ...filters: Array<W | undefined | null | false>
): W {
  const terms = [scope, ...filters].filter(
    (term): term is W => Boolean(term) && Object.keys(term as object).length > 0
  );
  if (terms.length === 0) return {} as W;
  // One term needs no wrapper — and it is copied rather than handed back, so a
  // caller that still assigns onto the result cannot reach into a builder's
  // object.
  if (terms.length === 1) return { ...terms[0] };
  // `W` is a Prisma `*WhereInput`; every one of them accepts `AND`, but the
  // generic parameter cannot express that, hence the assertion.
  return { AND: terms } as unknown as W;
}
