import { logAdminChange } from '@/lib/activity';
import { myAccountsWhere } from '@/lib/accountOwner';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isCompanyVerificationStatus } from '@/lib/companyVerification';
import { z } from 'zod';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { enforceQuota } from '@/lib/quota';
import { quotaError } from '@/lib/quotaRule';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { similarCompaniesRefusal } from '@/lib/companyDuplicates';
import { requirePermission } from '@/lib/authz';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { openPositionsInclude } from '@/lib/openPositions';
import { redactCompanyForReader } from '@/lib/companyVisibility';
import { marketingEmailPermissionFilter } from '@/lib/contactPermission';
import { NO_MATCH, scopeForRole, logScopeDenial, andScope } from '@/lib/authzScope';
import {
  companySortKeys,
  derivedPageWindow,
  isDerivedSort,
  isFollowUpSort,
  parseCompanySort,
  rankByDerivedKey,
  type CompanySortRelation,
} from '@/lib/companySort';
import { ACCOUNT_CONTACT_KINDS, laterContact } from '@/lib/accountNoteRule';
import { accountContactDates } from '@/lib/accountNotes';
import { contactSinceWhere, lastContactByCompany, quietRelationWhere } from '@/lib/lastContact';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { reminderDaysReader } from '@/lib/relationHealthLive';
import { DAY_MS } from '@/lib/stageClock';
import { REAL_STAGE_MOVE } from '@/lib/stageChange';
import type { Prisma } from '@prisma/client';
import { attributeTextWhere, parseAttributeFilter } from '@/lib/orgAttributesRule';
import { parseTagIds } from '@/lib/tags';
import { searchWhere } from '@/lib/searchText';
import { logger } from '@/lib/logger';

// The `name` order, made total. `Company.name` is not unique (the marketing
// import dedupes on name + country), and MySQL may return tied rows in a
// different order for a different LIMIT/OFFSET — so without the id two
// same-named accounts could repeat on one page and vanish from the next. The
// derived orders page their never-moved tail with this same order (#2528), so
// the two stay one definition.
const COMPANY_NAME_ORDER: Prisma.CompanyOrderByWithRelationInput[] = [
  { name: 'asc' },
  { id: 'asc' },
];

const companySchema = z.object({
  name: z.string().trim().min(1, 'Company name is required').max(TEXT_LIMITS.companyName),
  description: z.string().max(TEXT_LIMITS.companyDescription).optional(),
  contactEmail: z
    .string()
    .email('Invalid contact email')
    .max(TEXT_LIMITS.companyContactEmail)
    .optional()
    .or(z.literal('')),
  industry: z.string().max(TEXT_LIMITS.companyIndustry).optional(),
  logoUrl: z.url().max(TEXT_LIMITS.companyLogoUrl).or(z.literal('')).optional(),
  size: z.string().max(TEXT_LIMITS.companySize).optional(),
  address: z.string().max(TEXT_LIMITS.companyAddress).optional(),
  quota: z.number().int().min(0).max(10000).nullable().optional(),
  // Set on resubmit after the similar-company warning (#4541): "yes, add it anyway".
  confirmDuplicate: z.boolean().optional(),
  // No `needs` any more (#1875): open positions are Requisitions, created on
  // /admin/requisitions. A legacy client still sending the key has it stripped
  // by zod rather than refused.
});

/** Same ceiling as `/api/candidates`, for the same reason: one page is a screen. */
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 24;

/**
 * A page number past this is a crafted URL, not navigation — at the maximum
 * page size it is still a hundred million rows deep.
 *
 * The ceiling is not cosmetic: `parseInt('9'.repeat(20))` is finite and > 0 but
 * not a SAFE integer, and `skip` is an `Int` as far as Prisma's runtime
 * validator is concerned, so an unbounded `page` turns a hand-typed query
 * string into a 500 — on the very parameter whose sibling (`sort`) has "an
 * invalid value must not 500" as an explicit acceptance criterion.
 */
const MAX_PAGE = 1_000_000;

const positiveInt = (raw: string | null, fallback: number, max: number): number => {
  const parsed = parseInt(raw ?? '', 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fail-closed role scoping (#2431). This handler used to stop at `if
    // (!session)`, so every signed-in role — MENTEE and SOURCE included — read
    // every company in the tenant, `contactEmail` and all. The scope is decided
    // once, in `authzScope.ts` (ADMIN everything, COMPANY its own row, MENTOR
    // the companies of its relations); a role with no builder is refused here.
    // Convention, not invention: scope UNDEFINED for the role → 403 (+ an
    // `authz.scope_denied` activity row); a row that exists but lies outside a
    // defined scope → simply absent from the list, and 404 on the detail route.
    const scope = await scopeForRole(session.user, 'company');
    if (!scope) {
      await logScopeDenial(session.user, 'GET /api/companies');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // The relation count is data about rows, not a harmless total: unfiltered,
    // it tells a MENTOR how many mentorships a company has altogether — other
    // mentors' included — which is exactly what the detail route's nested
    // `mentorships` are scoped against. So the count follows the same
    // `relation` scope. ADMIN's scope is `{}`; the plain `true` is kept there
    // so the admin query stays byte-identical to the one this handler always
    // ran. Only ADMIN/MENTOR/COMPANY reach this line (the others were refused
    // above) and all three have a `relation` builder, so the fallback is a
    // fail-closed guard, not a path.
    const relationScope = (await scopeForRole(session.user, 'relation')) ?? { id: NO_MATCH };
    const mentorshipCount = Object.keys(relationScope).length > 0 ? { where: relationScope } : true;
    // Staff are told when a company was last in contact, over the relations they
    // may read; the company itself is not told when its candidates were spoken to.
    const staff = session.user.role !== 'COMPANY';
    // What was noted on the company itself is the administrators' to read.
    const readsNotes = staff && session.user.role !== 'MENTOR';

    const { searchParams } = new URL(request.url);
    // Server-side ordering (#2436) and server-side search + pagination (#2437),
    // the shape `/api/candidates` already uses. `all=1` is the same escape
    // hatch it has: the screens that render a company <select> (assign a
    // mentorship, pick a company for an offer or a project) need every row, not
    // a page of them.
    const sort = parseCompanySort(searchParams.get('sort'));
    const search = (searchParams.get('search') ?? '').trim();
    const all = searchParams.get('all') === '1';
    const page = positiveInt(searchParams.get('page'), 1, MAX_PAGE);
    const pageSize = positiveInt(searchParams.get('pageSize'), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    // "Has provable e-mail permission" (#2577): the accounts whose EMAIL row
    // permits advertising mail by the one rule (src/lib/contactPermission.ts).
    // Any other value is no filter, never an error.
    const permissionFilter = searchParams.get('permission') === 'email' ? marketingEmailPermissionFilter() : undefined;
    // "My accounts" (#2397, #4162): the accounts the CALLER looks after or has
    // records at — the /sales/accounts rule, for an admin who also owns leads.
    // `none`: the accounts nobody looks after, which includes one whose named
    // person has been deactivated (#4802). Any other value is no filter.
    const ownerParam = searchParams.get('owner');
    const ownerFilter: Prisma.CompanyWhereInput | undefined =
      ownerParam === 'me' ? myAccountsWhere(session.user.id, {}) : ownerParam === 'none' ? { OR: [{ accountOwnerId: null }, { accountOwner: { isActive: false } }] } : undefined;
    // "From Klaviyo": the accounts a pull connector imported or matched — any
    // account with a Klaviyo profile link (docs/integrations/klaviyo.md). Any
    // other value is no filter.
    const sourceFilter: Prisma.CompanyWhereInput | undefined =
      searchParams.get('source') === 'klaviyo' ? { externalProfiles: { some: { provider: 'klaviyo' } } } : undefined;

    // The employer verification queue (#1865): `?verification=PENDING` is the
    // admin's review list. Any other value is no filter, never an error.
    const verification = searchParams.get('verification');
    const verificationFilter: Prisma.CompanyWhereInput | undefined = isCompanyVerificationStatus(verification)
      ? { verificationStatus: verification }
      : undefined;

    // The organisation's own labels, the administrators' to read: any of them, or
    // every one (`tagMode=and`), as in the candidate list.
    const tagIds = readsNotes ? parseTagIds(searchParams.get('tags')) : [];
    const tagFilter: Prisma.CompanyWhereInput | undefined =
      tagIds.length === 0 ? undefined
        : searchParams.get('tagMode') === 'and' ? { AND: tagIds.map((tagId) => ({ tags: { some: { tagId } } })) }
          : { tags: { some: { tagId: { in: tagIds } } } };

    // One value of one of its own attributes, likewise.
    const attribute = readsNotes ? parseAttributeFilter(searchParams.get('attr')) : null;
    const attributeFilter: Prisma.CompanyWhereInput | undefined =
      attribute ? { attributeValues: { some: { value: attribute.value, attribute: { key: attribute.key } } } } : undefined;

    // The admin list opens on the companies we work with (`0`) and keeps the
    // others in an archive (`1`). Any other value is no filter: a picker gets
    // `archivedAt` with each row and decides itself.
    const archived = searchParams.get('archived');
    const archiveFilter: Prisma.CompanyWhereInput | undefined =
      archived === '1' ? { archivedAt: { not: null } } : archived === '0' ? { archivedAt: null } : undefined;

    // The same two columns the client-side `filter()` used to match on, so the
    // move to the server is not also a change of what "search" means.
    const searchFilter = search
      ? searchWhere<Prisma.CompanyWhereInput>(search, (text) => [
          { name: text },
          { industry: text },
          // Whoever reads the whole record finds it by the people to call there and by its own numbers too, as in the global search.
          ...(readsNotes ? [{ contactName: text }, { contactEmail: text }, { contactPhone: text }, { contacts: { some: { OR: [{ name: text }, { email: text }, { phone: text }] } } }, attributeTextWhere(text)] : []),
        ])
      : undefined;

    return await withTenantScope(session, async () => {
      // Went quiet: an open record, and nobody at the company in contact for the
      // organisation's reminder period. Any other value is no filter.
      let quietFilter: Prisma.CompanyWhereInput | undefined;
      if (staff && searchParams.get('contact') === 'quiet') {
        const orgId = resolveOrgId(session);
        const [stages, days] = await Promise.all([resolvePipelineStages(orgId), reminderDaysReader()(orgId)]);
        const since = new Date(Date.now() - days * DAY_MS);
        const [quiet, contacted] = await Promise.all([quietRelationWhere(stages, since), contactSinceWhere(since)]);
        quietFilter = {
          mentorships: { some: andScope(relationScope, quiet), none: andScope(relationScope, contacted) },
          ...(readsNotes && { accountNotes: { none: { kind: { in: [...ACCOUNT_CONTACT_KINDS] }, happenedAt: { gte: since } } } }),
        };
      }
      // `andScope` copies the builder's object; for ADMIN with no search it is
      // `{}`, which Prisma treats exactly like no `where` at all.
      //
      // Tenant (#2542): the role scope above says WHICH of the tenant's
      // companies a role may read; it has never said which tenant. With
      // MT_ENFORCE_ISOLATION off — every deployment today — the middleware
      // injects nothing, and a MARKETING admin read the INTERNSHIP tenant's
      // whole company book. So the tenant is one more conjunct, by hand
      // (src/lib/tenantFilter.ts, the same `resolveOrgId(session)` the
      // middleware reads). Every query below
      // (count, the derived-sort head and tail, the `company: { is: where }`
      // relation filter) is built from this one `where`.
      const matching = andScope<Prisma.CompanyWhereInput>(
        scope,
        (await tenantWhere(session)) as Prisma.CompanyWhereInput,
        searchFilter,
        permissionFilter,
        ownerFilter,
        sourceFilter,
        verificationFilter,
        quietFilter,
        tagFilter,
        attributeFilter,
      );
      const where = andScope<Prisma.CompanyWhereInput>(matching, archiveFilter);
      // A company picker shows names: every row of them, without the accounts behind.
      if (searchParams.get('view') === 'names') {
        const companies = await prisma.company.findMany({ where, select: { id: true, name: true, archivedAt: true }, orderBy: COMPANY_NAME_ORDER });
        return NextResponse.json({ companies, total: companies.length });
      }
      const include = {
        // Open positions come from Requisition only (#1875).
        requisitions: openPositionsInclude,
        // The e-mail row only, for the list's permission badge (#2577).
        contactPermissions: {
          where: { channel: 'EMAIL' as const },
          select: { channel: true, basis: true, revokedAt: true, confirmedAt: true, address: true },
        },
        _count: { select: { mentorships: mentorshipCount } },
        attributeValues: { select: { value: true, attribute: { select: { key: true } } } },
        tags: { select: { tag: { select: { id: true, name: true, color: true } } }, orderBy: { tag: { name: 'asc' as const } } },
      };

      const total = await prisma.company.count({ where });
      // What the same search and filters find on the other side of the archive.
      const elsewhere = archiveFilter
        ? await prisma.company.count({ where: withinTenant<Prisma.CompanyWhereInput>({ AND: [matching, { archivedAt: archived === '1' ? null : { not: null } }] }, await tenantWhere(session)) })
        : undefined;
      const skip = (page - 1) * pageSize;

      let companies;
      if (!isDerivedSort(sort)) {
        companies = await prisma.company.findMany({
          where,
          include,
          orderBy: sort === 'created' ? [{ createdAt: 'desc' }, { id: 'asc' }] : COMPANY_NAME_ORDER,
          ...(all ? {} : { skip, take: pageSize }),
        });
      } else {
        // "Last stage movement" and "longest waiting in stage" are not columns
        // on Company and cannot be reached by Prisma's `orderBy` (it only
        // crosses a to-many relation through `_count`), so they are ranked
        // here. Bounded since #2528 — this used to read every scoped company
        // (needs, `_count` and all) plus EVERY StatusChange of every relation
        // of those companies, on any `?sort=movement`, just to slice a page.
        // Now the database does the heavy half:
        //
        //   1. the scoped relations that have EVER really moved — three narrow
        //      columns each, no history;
        //   2. their newest real move, as a `MAX(createdAt) … GROUP BY` — one
        //      row per relation. Not a nested `statusChanges: { take: 1 }`:
        //      across many parents Prisma 5 drops that LIMIT and paginates in
        //      the engine, so every real row would still be loaded;
        //   3. the names of the accounts that got a key, to rank them;
        //   4. full rows for the page only — the keyed head, and then the
        //      keyless tail, which is last by definition and in name order, so
        //      the database pages it (`derivedPageWindow`).
        //
        // Scoped exactly like the `_count` above, and for the same reason: an
        // ORDER derived from rows the caller may not read is still a fact about
        // them. Unscoped, `sort=movement` would rank a MENTOR's companies by
        // when OTHER mentors last moved a stage there — the inference the count
        // comment three screens up refuses to allow.
        let relations: CompanySortRelation[];
        if (isFollowUpSort(sort)) {
          // `followup` (#2563): the owners' next-action dates on the account's
          // ACTIVE records. Same relation scope as the other derived orders,
          // for the same reason — a MENTOR's list must not be ordered by
          // follow-ups other mentors set. One narrow row per dated record.
          const dated = await prisma.mentorshipRelation.findMany({
            where: andScope(relationScope, {
              company: { is: where },
              status: 'ACTIVE',
              nextActionAt: { not: null },
            }),
            select: { companyId: true, startDate: true, nextActionAt: true },
          });
          relations = dated.map((r) => ({ ...r, statusChanges: [] }));
        } else {
          const moved = await prisma.mentorshipRelation.findMany({
            where: andScope(relationScope, {
              company: { is: where },
              // The query-side twin of stageClock's `isRealMove` (#2264): a
              // relation whose only rows are no-ops has never moved.
              statusChanges: { some: REAL_STAGE_MOVE },
            }),
            select: { id: true, companyId: true, startDate: true },
          });
          // StatusChange carries no `orgId` of its own, so it is reached through
          // the relation ids the tenant-scoped query above returned — never
          // through a nested relation filter, which the middleware does not see.
          const lastMoves = moved.length
            ? await prisma.statusChange.groupBy({
                by: ['relationId'],
                where: { ...REAL_STAGE_MOVE, relationId: { in: moved.map((r) => r.id) } },
                _max: { createdAt: true },
              })
            : [];
          const lastMoveOf = new Map(lastMoves.map((m) => [m.relationId, m._max.createdAt]));
          // Each relation hands the clock its single newest real move, which
          // `StageClockSource` accepts as is (the no-ops were filtered by the
          // query). So "has this record ever moved" and both keys are still
          // decided by `companySortKeys` / `lastStageMoveAt`, nowhere else.
          relations = moved.map((r) => {
            const at = lastMoveOf.get(r.id);
            return {
              companyId: r.companyId,
              startDate: r.startDate,
              statusChanges: at ? [{ createdAt: at }] : [],
            };
          });
        }
        const keys = companySortKeys(relations, sort);

        // `where` again, so the head is the scoped + searched set by the same
        // rule as `total`, whatever the relation filter above reached.
        const keyed = keys.size
          ? await prisma.company.findMany({
              where: andScope(where, { id: { in: [...keys.keys()] } }),
              select: { id: true, name: true },
            })
          : [];
        const ranked = rankByDerivedKey(keyed, keys).map((c) => c.id);

        const slot = all ? null : derivedPageWindow(ranked.length, skip, pageSize);
        const headIds = slot ? ranked.slice(slot.headStart, slot.headEnd) : ranked;
        const tailWhere = andScope(where, ranked.length > 0 && { id: { notIn: ranked } });
        const [head, tail] = await Promise.all([
          headIds.length
            ? prisma.company.findMany({ where: andScope(where, { id: { in: headIds } }), include })
            : [],
          !slot || slot.tailTake > 0
            ? prisma.company.findMany({
                where: tailWhere,
                include,
                orderBy: COMPANY_NAME_ORDER,
                ...(slot ? { skip: slot.tailSkip, take: slot.tailTake } : {}),
              })
            : [],
        ]);
        const headById = new Map(head.map((c) => [c.id, c]));
        companies = [
          ...headIds.flatMap((id) => {
            const row = headById.get(id);
            return row ? [row] : [];
          }),
          ...tail,
        ];
      }

      // Named from the rows, not from the caller's list of active colleagues: an
      // owner who has left was missing there, and the account looked ownerless.
      const ownerIds = [...new Set(companies.flatMap((c) => c.accountOwnerId ?? []))];
      const owners = ownerIds.length
        ? await prisma.user.findMany({
            where: withinTenant<Prisma.UserWhereInput>({ id: { in: ownerIds } }, await tenantWhere(session)),
            select: { id: true, fullName: true, isActive: true },
          })
        : [];
      const ownerById = new Map(owners.map((o) => [o.id, o]));

      // When each company on the page was last in contact, over all its records.
      const contactAt = staff && !all && companies.length > 0
        ? await lastContactByCompany(await prisma.mentorshipRelation.findMany({
            where: withinTenant(andScope(relationScope, { companyId: { in: companies.map((c) => c.id) } }), await tenantWhere(session)),
            select: { id: true, menteeId: true, companyId: true },
          }))
        : new Map<string, Date>();
      const notedAt = readsNotes && !all ? await accountContactDates(session, companies.map((c) => c.id)) : new Map<string, Date>();

      // Which ROWS came back is the scope above (#2431); which COLUMNS of
      // them a non-admin may read is src/lib/companyVisibility.ts — the tax id
      // and the named contact's direct line are ADMIN-only even for a MENTOR
      // who legitimately reads this company.
      return NextResponse.json({
        companies: companies.map((c) =>
          redactCompanyForReader({ ...c, lastContactAt: laterContact(contactAt.get(c.id), notedAt.get(c.id)), accountOwner: ownerById.get(c.accountOwnerId ?? '') ?? null }, session.user.role)
        ),
        total,
        elsewhere,
        page,
        pageSize,
        sort,
      });
    });
  } catch (error) {
    logger.error('Get companies error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const gate = await requirePermission('company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    return await withTenantScope(session, async () => {
    const body = await request.json().catch(() => null);
    const parsed = companySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const { contactEmail, confirmDuplicate, ...companyData } = parsed.data;

    // The plan's company band (#1752): refuses the next company, never touches
    // an existing one. Fails open for the default org and for MARKETING.
    const companies = await enforceQuota(resolveOrgId(session), 'COMPANIES');
    if (!companies.allowed) return NextResponse.json(quotaError(companies), { status: 403 });

    // Warn, never block (#4541): the same pre-flight as a mentee added by hand (#841).
    if (!confirmDuplicate) {
      const similar = await similarCompaniesRefusal((await tenantWhere(session)) as Prisma.CompanyWhereInput, parsed.data);
      if (similar) return NextResponse.json(similar, { status: 409 });
    }

    const company = await prisma.company.create({
      data: {
        ...companyData,
        // Stamped by hand (#2542): with the flag off the middleware fills
        // nothing in, and a NULL-org company would be invisible to the very
        // admin who just created it now that the list is org-scoped.
        orgId: resolveOrgId(session),
        contactEmail: contactEmail || null,
      },
      include: { requisitions: openPositionsInclude },
    });

    await logAdminChange(session, request, 'company.create', { type: 'Company', id: company.id }, company.name);
    return NextResponse.json({ company }, { status: 201 });
    });
  } catch (error) {
    logger.error('Create company error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
