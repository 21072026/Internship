import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { getMentorAvailability, type MentorAvailabilityInput } from '@/lib/mentorAvailability';
import { selfSelectedCounts } from '@/lib/selfMatchSeats';
import { applyScanCap, matchesTextFilters, pageSlice, toStringArray } from '@/lib/mentorDirectory';
import { skillTermWhere } from '@/lib/skillFilter';
import type { Prisma } from '@prisma/client';
import { requireCapability } from '@/lib/capabilityGate';
import { notBenched } from '@/lib/participantState';

// Upper bound on the rows the in-memory filter branch is allowed to scan
// (#1820). The skill filter is SQL now (`skillTermWhere`, over the taxonomy
// join table and the free-text column); only the language filter (languages
// are still a JSON list with no taxonomy) and `accepting` (derived, not a
// column) run in JavaScript. It is NOT a page size and it is NOT silent —
// whenever the scan reaches it the response says `partial: true` and names the
// cap, and the directory renders a "this list may be incomplete" notice.
const JS_FILTER_SCAN_CAP = 2000;

// GET — mentee-facing mentor directory (#938, story #900). Privacy-safe by
// construction: a mentor is listed ONLY with publicProfile=true AND an active
// MENTOR_DIRECTORY_VISIBILITY consent (granted, not revoked) — the same
// double-opt-in pattern as the company talent pool (#527). Revoking the
// consent removes the card immediately. The select below is a strict
// allowlist: email/phone/whatsapp are never read, so they can never leak.
export async function GET(request: Request) {
  // Fail-closed role gate (#831): only the roles that are explicitly part of
  // the mentee↔mentor matching flow may browse the directory. COMPANY and
  // SOURCE (and anything added later) get 403 — they have their own,
  // separately-consented surfaces (e.g. the talent pool).
  const gate = await requireRoleOrPermission(['MENTEE', 'MENTOR'], 'user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // The directory belongs to the `mentorship` module, like its page (/mentors).
  const denied = await requireCapability(resolveOrgId(session), 'mentorship');
  if (denied) return denied;

  return await withTenantScope(session, async () => {
    const { searchParams } = new URL(request.url);
    const skill = (searchParams.get('skill') || '').trim().slice(0, 60);
    const language = (searchParams.get('language') || '').trim().slice(0, 60).toLowerCase();
    const acceptingOnly = searchParams.get('accepting') === '1';
    // Single-mentor lookup (#1773): the portal's request panel has to resolve
    // one specific id — the ?mentor=<id> deep link — and cannot do that by
    // searching a page of the list, because a page holds at most 50 rows and
    // the mentor it needs may be on any of them. Asking for the one id instead
    // is both cheaper and honest about what a miss means.
    const mentorId = (searchParams.get('mentorId') || '').trim().slice(0, 64);
    const page = pageNumber(searchParams.get('page'));
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '12', 10) || 12));
    // A mentee browsing here is choosing for themselves (#1808), so a mentor at
    // their self-match limit reads `self_match_full` and drops out of
    // `accepting=1`. Mentor/admin viewers keep the plain capacity answer.
    const selfSelect = session.user.role === 'MENTEE';

    // Visibility = publicProfile opt-in AND an active MENTOR_DIRECTORY_VISIBILITY
    // consent (#937, GDPR basis for mentee-facing exposure). Revoking the
    // consent removes the mentor from the directory immediately.
    const where: Prisma.UserWhereInput = {
      role: 'MENTOR',
      isActive: true,
      // A benched mentor (#1778) is not offered to a mentee choosing one.
      ...notBenched(),
      publicProfile: true,
      orgId: resolveOrgId(session),
      consents: { some: { type: 'MENTOR_DIRECTORY_VISIBILITY', grantedAt: { not: null }, revokedAt: null } },
    };

    // Single-mentor lookup (#1773): narrowing the SAME visibility clause to one
    // id is what makes the portal's ?mentor=<id> resolution honest — an empty
    // result means "not directory-visible", never "not on the page you looked
    // at". It has to be a narrowing of this object and not a separate query, or
    // the two would drift the first time the visibility rule changes.
    if (mentorId) where.id = mentorId;

    // Skill (#1820): a relation/id `where`, so it narrows the count and the page
    // in SQL — a mentor holding the skill is found wherever they sort.
    // Interests stay part of a skill match, as they always were.
    if (skill) {
      where.AND = [{ OR: [await skillTermWhere(resolveOrgId(session), skill), { interests: { contains: skill } }] }];
    }

    const select = {
      id: true,
      fullName: true,
      displayName: true,
      avatarUrl: true,
      bio: true,
      city: true,
      country: true,
      skills: true,
      languages: true,
      interests: true,
      mentorCapacity: true,
      acceptingMentees: true,
      selfMatchLimit: true,
    } as const;

    // `fullName` is neither unique nor indexed, so ordering by it alone leaves
    // ties to the filesort — and MySQL is explicitly free to break them
    // differently for a different LIMIT/OFFSET. With `skip`/`take` paging over
    // that, two mentors sharing a name can land on page 1 AND page 2, or on
    // neither. The `id` tiebreaker makes the order total, which is what makes
    // the pages disjoint and complete (same shape as /api/offers).
    const orderBy: Prisma.UserOrderByWithRelationInput[] = [{ fullName: 'asc' }, { id: 'asc' }];

    const fetchCards = (args: { where: Prisma.UserWhereInput; skip?: number; take?: number }) =>
      prisma.user.findMany({ where: args.where, select, orderBy, skip: args.skip, take: args.take });
    type CardRow = Awaited<ReturnType<typeof fetchCards>>[number];

    // One groupBy covers the ACTIVE-mentee count of every mentor in `ids` (same
    // approach as /api/users?view=mentorAvailability) instead of a query per
    // mentor. Callers pass the smallest set they can get away with: the page,
    // or — when `accepting=1` forces it — the rows that survived the text
    // filters. Never the whole pre-filter scan.
    const activeCounts = async (ids: string[]) => {
      if (!ids.length) return new Map<string, number>();
      const counts = await prisma.mentorshipRelation.groupBy({
        by: ['mentorId'],
        where: { mentorId: { in: ids }, status: 'ACTIVE' },
        _count: { _all: true },
      });
      return new Map(counts.map((c) => [c.mentorId, c._count._all]));
    };

    // The self-select seats are read only when they can change the answer: a
    // mentee viewer, and only for mentors who set a limit at all.
    const seatCounts = async (rows: { id: string; selfMatchLimit: number | null }[]) =>
      selfSelect ? selfSelectedCounts(rows.filter((r) => r.selfMatchLimit != null).map((r) => r.id)) : new Map<string, number>();

    const availabilityOf = (
      r: { id: string; mentorCapacity: number | null; acceptingMentees: boolean | null; selfMatchLimit: number | null },
      counts: Map<string, number>,
      seats: Map<string, number>
    ) => {
      const input: MentorAvailabilityInput = {
        mentorCapacity: r.mentorCapacity,
        activeMenteeCount: counts.get(r.id) ?? 0,
        acceptingMentees: r.acceptingMentees,
        ...(selfSelect ? { selfMatchLimit: r.selfMatchLimit, selfSelectedCount: seats.get(r.id) ?? 0, context: 'self_select' as const } : {}),
      };
      return getMentorAvailability(input).status;
    };

    const toCards = async (rows: CardRow[]) => {
      const [counts, seats] = await Promise.all([activeCounts(rows.map((r) => r.id)), seatCounts(rows)]);
      return rows.map((r) => ({
        id: r.id,
        fullName: r.fullName,
        displayName: r.displayName,
        avatarUrl: r.avatarUrl,
        bio: r.bio,
        city: r.city,
        country: r.country,
        skills: toStringArray(r.skills),
        languages: toStringArray(r.languages),
        interests: r.interests,
        mentorCapacity: r.mentorCapacity,
        acceptingMentees: r.acceptingMentees,
        availabilityStatus: availabilityOf(r, counts, seats),
      }));
    };

    // Which filters can the database do, and which are still stuck in JS?
    //   skill     — SQL since #1820 (above), so it never forces the JS branch.
    //   language  — matched inside the `languages` JSON array; no taxonomy yet.
    //   accepting — derived from getMentorAvailability(), i.e. the
    //     mentor's own preference compared against a *counted* number of ACTIVE
    //     relations. Not a column, so not a `where` clause either.
    if (!(language || acceptingOnly)) {
      // The whole query is expressible in SQL, so let the database do both jobs:
      // one page of rows, and a count over the SAME where the page came from.
      // This is the branch /api/candidates already uses (#1392).
      const [rows, total] = await Promise.all([
        fetchCards({ where, skip: (page - 1) * pageSize, take: pageSize }),
        prisma.user.count({ where }),
      ]);
      return NextResponse.json({ mentors: await toCards(rows), total, page, pageSize, partial: false });
    }

    // Fetch → filter → slice. The old code did `take: 500` here and then
    // reported the size of the survivors as the total, so a mentor holding the
    // searched skill but sorting 501st did not exist and nothing said the
    // answer was partial (#1820). The cap is now far higher, and — the actual
    // fix — reaching it is reported instead of hidden.
    //
    // The scan reads only the columns the JS filter itself needs. /mentors
    // re-runs this 300 ms after every keystroke in the skill/language boxes, so
    // dragging up to CAP full cards (bio and all) through the Node heap per
    // keystroke would be a real regression; the card payload is re-read below
    // for the ≤ pageSize rows that actually survive.
    const scanned = await prisma.user.findMany({
      where,
      select: {
        id: true,
        skills: true,
        languages: true,
        interests: true,
        mentorCapacity: true,
        acceptingMentees: true,
        selfMatchLimit: true,
      },
      orderBy,
      take: JS_FILTER_SCAN_CAP + 1, // limit+1 probe: the extra row is what makes `partial` exact
    });
    const { rows: scanRows, truncated: partial } = applyScanCap(scanned, JS_FILTER_SCAN_CAP);

    // The skill is already part of `where`; only the language is matched here.
    let matches = scanRows.filter((r) => matchesTextFilters(r, '', language));
    if (acceptingOnly) {
      const [counts, seats] = await Promise.all([activeCounts(matches.map((r) => r.id)), seatCounts(matches)]);
      matches = matches.filter((r) => availabilityOf(r, counts, seats) === 'available');
    }

    // `total` describes the set that was actually filtered — never a truncated
    // read dressed up as a complete one. If the scan itself hit the cap, say so
    // explicitly so the UI can warn instead of quietly under-reporting.
    const total = matches.length;
    const pageIds = pageSlice(matches, page, pageSize).map((r) => r.id);
    // Re-read the full card payload for just this page. The visibility `where`
    // is re-applied alongside the ids, so the allowlisted select can never be
    // reached through an id that would not pass the consent gate on its own.
    const cardRows = pageIds.length ? await fetchCards({ where: { AND: [where, { id: { in: pageIds } }] } }) : [];
    const byId = new Map(cardRows.map((r) => [r.id, r]));
    const ordered = pageIds.map((id) => byId.get(id)).filter((r): r is CardRow => Boolean(r));

    return NextResponse.json({
      mentors: await toCards(ordered),
      total,
      page,
      pageSize,
      partial,
      ...(partial ? { cap: JS_FILTER_SCAN_CAP } : {}),
    });
  });
}
