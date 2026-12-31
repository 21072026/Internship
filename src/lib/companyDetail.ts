// The account detail read (#2560), shared by the ADMIN page
// (/admin/companies/[id]) and the sales rep's own view of it
// (/sales/accounts/[id], #2580).
//
// A SERVER read, so nothing here passes through an API route's filters. Every
// query therefore carries the tenant filter by hand (`withinTenant`, #2542):
// another tenant's company id comes back as `null` — the caller answers 404, the
// same as an id that does not exist.
//
// `ownerId` is the rep's row scope. Without it (the ADMIN page) the queries are
// exactly the ones #2560 shipped. With it:
//   - the company is found only when this person looks after the account
//     (#4162, src/lib/accountOwner.ts) or at least one relation of theirs, in
//     this tenant, points at it — the MENTOR `company` scope of
//     src/lib/authzScope.ts narrowed to the owner side (a sales rep is never the
//     mentee of a record);
//   - the funnel table lists only that owner's relations, and the interaction
//     list only interactions on them — a rep who shares an account with a
//     colleague never reads the colleague's leads or notes;
//   - the chain of earlier owners stays: it is the history of the rep's OWN
//     record (who worked it before), read through the tenant filter.
// The team read opens an account with every record on it, but a colleague's
// follow-up and estimated value stay the owner's, exactly as on the lead page
// (#4273): they reach the owner, an admin, the dispatcher, and a rep only where
// the org lets the team read whole records (salesTeamDetailAllowed).
// Opening the page is a read of the customer record either way, so both write
// the same `company.view` ActivityLog entry as GET /api/companies/[id] (#2433).

import { usageSeries } from '@/lib/usageRule';
import { profileInfo } from '@/lib/klaviyoRule';
import { endedByChurn } from '@/lib/relationLifecycle';
import type { Session } from 'next-auth';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { logViewActivity } from '@/lib/activity';
import { CONTACT_SELECT } from '@/lib/companyContacts';
import type { HeaderSource } from '@/lib/clientIp';
import { openPositionsInclude } from '@/lib/openPositions';
import { myAccountsWhere } from '@/lib/accountOwner';
import { canSeeNextAction } from '@/lib/nextActionRule';
import { isSalesDispatcher } from '@/lib/salesDispatcher';
import { salesTeamDetailAllowed } from '@/lib/salesBook';
import { NO_MATCH, programGrantsFor, scopeForRole } from '@/lib/authzScope';
import { programRelationWhere } from '@/lib/programScopeRule';

/** Days of product usage the account page charts (#2448). */
const USAGE_DAYS = 90;

/** How many funnel records and interactions the page lists. An account holds a
 *  handful of each; the bound only keeps a pathological one from rendering
 *  thousands of rows. */
const RELATION_LIMIT = 100;
const INTERACTION_LIMIT = 10;
/** How far back the "continues an earlier pairing" chain is followed. */
const CHAIN_DEPTH_LIMIT = 10;

export async function loadCompanyDetail({
  session,
  id,
  tenant,
  headers,
  ownerId,
}: {
  session: Session;
  id: string;
  tenant: TenantWhere;
  headers: HeaderSource['headers'];
  ownerId?: string;
}) {
  const viewer = { id: session.user.id, role: session.user.role };
  const readsWholeRecords =
    viewer.role === 'ADMIN' || !!ownerId || (await isSalesDispatcher(viewer.id)) || (await salesTeamDetailAllowed(session));
  // A PROGRAM_ADMIN (#1577) opens the accounts its grants reach, with the
  // relations of its programmes only — what GET /api/companies/[id] answers.
  const grants = ownerId ? null : await programGrantsFor(session.user);
  const ownRelations: Prisma.MentorshipRelationWhereInput = ownerId
    ? { mentorId: ownerId }
    : grants
      ? (programRelationWhere(grants) as Prisma.MentorshipRelationWhereInput)
      : {};
  const reach: Prisma.CompanyWhereInput = ownerId
    ? myAccountsWhere(ownerId, tenant)
    : grants
      ? ((await scopeForRole(session.user, 'company')) ?? { id: NO_MATCH })
      : {};
  return withTenantScope(session, async () => {
    const company = await prisma.company.findFirst({
      where: withinTenant(
        { AND: [{ id }, reach] },
        tenant,
      ),
      include: {
        // Open positions: Requisition only (#1875).
        requisitions: openPositionsInclude,
        // The address book beyond the primary contact (#2442). Each row carries
        // its own orgId: filtered on it like the relations below.
        contacts: {
          where: withinTenant({}, tenant),
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          select: CONTACT_SELECT,
        },
        // The marketplaces, shop systems and carriers it works on (#2408).
        channels: {
          where: withinTenant({}, tenant),
          orderBy: { channel: 'asc' },
          select: { channel: true, status: true },
        },
        // May we contact this account, and the proof (#2577). The row carries
        // its own orgId: filtered on it like the relations below.
        contactPermissions: {
          where: withinTenant({}, tenant),
          orderBy: { channel: 'asc' },
          select: {
            channel: true,
            basis: true,
            source: true,
            address: true,
            textVersion: true,
            textLocale: true,
            requestedAt: true,
            confirmedAt: true,
            reason: true,
            revokedAt: true,
            revokedVia: true,
            updatedAt: true,
          },
        },
        mentorships: {
          // The relation carries its own orgId: filtered on it too, so a
          // relation of another tenant pointing at this company (a bad import)
          // is not shown here.
          where: withinTenant(ownRelations, tenant),
          orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
          take: RELATION_LIMIT,
          select: {
            id: true,
            status: true,
            pipelineStatus: true,
            startDate: true,
            trialStartedAt: true,
            trialEndsAt: true,
            nextActionAt: true,
            nextActionNote: true,
            value: { select: { valueMinor: true, currency: true, expectedCloseOn: true } },
            // The chain link is resolved below, through the tenant filter —
            // not via the `previousRelation` include, which would follow the
            // foreign key into whatever tenant it points at.
            previousRelationId: true,
            mentor: { select: { id: true, fullName: true } },
            mentee: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!company) return null;

    // Read through the tenant filter like every other row here, not by the
    // foreign key: a bad import must not print another tenant's person.
    const accountOwner = company.accountOwnerId
      ? await prisma.user.findFirst({
          where: withinTenant({ id: company.accountOwnerId }, tenant),
          select: { id: true, fullName: true, isActive: true },
        })
      : null;

    // "Continues an earlier pairing with X, Y" (#2289): the whole
    // previousRelationId chain, newest predecessor first. mentorTransfer only
    // chains relations inside one org, but a chain written by a bad import must
    // not print another tenant's mentor name here, so every earlier relation is
    // read with the same tenant filter as every other row on the page — a link
    // that leaves the tenant simply ends the chain. One query per hop, capped:
    // a reassignment chain is a handful long, and the cap also stops a cycle.
    const chainRows = new Map<string, { mentorName: string; previousRelationId: string | null; churned: boolean }>();
    let frontier = [
      ...new Set(company.mentorships.map((r) => r.previousRelationId).filter((v): v is string => !!v)),
    ];
    for (let hop = 0; hop < CHAIN_DEPTH_LIMIT && frontier.length > 0; hop++) {
      const rows = await prisma.mentorshipRelation.findMany({
        where: withinTenant({ id: { in: frontier } }, tenant),
        select: { id: true, previousRelationId: true, lifecycleState: true, mentor: { select: { fullName: true } } },
      });
      for (const row of rows) {
        chainRows.set(row.id, { mentorName: row.mentor.fullName, previousRelationId: row.previousRelationId, churned: endedByChurn(row) });
      }
      frontier = [
        ...new Set(
          rows.map((row) => row.previousRelationId).filter((v): v is string => !!v && !chainRows.has(v)),
        ),
      ];
    }
    const relations = company.mentorships.map((r) => {
      // The chain says WHY each link exists (#2842): an owner change lists the
      // earlier owners; a churned journey makes this one a win-back. Two
      // labels, because "continues a pairing with X" is false for a customer
      // who left and came back.
      const earlierMentors: string[] = [];
      let wonBack = false;
      const seen = new Set<string>();
      let cursor = r.previousRelationId;
      while (cursor && !seen.has(cursor) && seen.size < CHAIN_DEPTH_LIMIT) {
        seen.add(cursor);
        const row = chainRows.get(cursor);
        if (!row) break;
        if (row.churned) wonBack = true;
        else earlierMentors.push(row.mentorName);
        cursor = row.previousRelationId;
      }
      const ownersView = readsWholeRecords || canSeeNextAction(viewer, { mentorId: r.mentor.id });
      return {
        ...r,
        ...(ownersView ? {} : { nextActionAt: null, nextActionNote: null, value: null }),
        earlierMentors,
        wonBack,
      };
    });

    // The table shows the newest ones. The open value above it is a sum of all of
    // them, so the deals the table leaves out are read for it as well.
    const older =
      relations.length < RELATION_LIMIT
        ? []
        : await prisma.mentorshipRelation.findMany({
            where: withinTenant({ AND: [{ companyId: company.id, id: { notIn: relations.map((r) => r.id) } }, ownRelations] }, tenant),
            select: { status: true, pipelineStatus: true, mentorId: true, value: { select: { valueMinor: true, currency: true } } },
          });
    const olderDeals = older.map(({ mentorId, ...r }) => ({
      ...r,
      value: readsWholeRecords || canSeeNextAction(viewer, { mentorId }) ? r.value : null,
    }));

    const interactions = await prisma.interactionLog.findMany({
      where: {
        relation: withinTenant({ AND: [{ companyId: company.id }, ownRelations] }, tenant),
      },
      orderBy: { date: 'desc' },
      take: INTERACTION_LIMIT,
      select: {
        id: true,
        date: true,
        type: true,
        subject: true,
        notes: true,
        relation: { select: { id: true, mentee: { select: { id: true, fullName: true } } } },
      },
    });

    // Product usage, last 90 days (#2448): read from the (companyId, date)
    // unique index. Rows only — a day without a row stays "no data" in
    // usageSeries(), never a zero.
    const usageFrom = new Date(Date.now() - USAGE_DAYS * 24 * 60 * 60 * 1000);
    const usageRows = await prisma.companyUsage.findMany({
      where: { companyId: company.id, date: { gte: usageFrom } },
      select: { date: true, transactions: true },
      orderBy: { date: 'asc' },
    });
    const usage = usageSeries(usageRows, new Date(), USAGE_DAYS);

    // What a pull connector knows about this account (docs/integrations/klaviyo.md):
    // information only, shown as the provider sent it on its last sync.
    const externalProfiles = (
      await prisma.externalProfileLink.findMany({
        // The link's orgId is required, so it is pinned to the account's own org
        // rather than through withinTenant(), whose legacy `orgId: null` branch
        // Prisma refuses on a required column.
        where: { companyId: company.id, erasedAt: null, ...(company.orgId ? { orgId: company.orgId } : {}) },
        select: { provider: true, sourceName: true, consent: true, attributes: true, profileUpdatedAt: true },
        orderBy: { createdAt: 'asc' },
        take: 5,
      })
    ).map(profileInfo);

    await logViewActivity({
      action: 'company.view',
      reader: session.user,
      targetType: 'company',
      targetId: company.id,
      request: { headers },
    });

    return { company: { ...company, mentorships: relations }, olderDeals, accountOwner, interactions, usage, externalProfiles };
  });
}

export type CompanyDetailData = NonNullable<Awaited<ReturnType<typeof loadCompanyDetail>>>;
