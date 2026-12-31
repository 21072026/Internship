import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { leadAddressWhere } from '@/lib/leadContact';
import { withRealEmails } from '@/lib/shownAddresses';
import { CANDIDATE_SELECT, scanDuplicatePairs } from '@/lib/duplicateDetection';
import { PICK_LIMIT, recordPickOf } from '@/lib/recordPick';
import { searchWhere } from '@/lib/searchText';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { withTenantScope } from '@/lib/orgContext';
import { requirePermission } from '@/lib/authz';

// GET — full duplicate scan over the org's candidates (#841). Read-only:
// returns every suspicious MENTEE pair, strongest signals first. Feeds the
// admin duplicates page; merging goes through ./merge. With `?q=` or `?id=` it
// answers records to pick a pair from by hand (#4566).
export async function GET(request: Request) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const pick = recordPickOf(params);
    if (pick) {
      const wanted: Prisma.UserWhereInput = pick.id
        ? { id: pick.id }
        : searchWhere<Prisma.UserWhereInput>(pick.q, (text) => [{ fullName: text }, { email: text }, { phone: text }, ...leadAddressWhere(text)]);
      const records = await prisma.user.findMany({
        // An erased record cannot be merged, so it is not offered.
        where: withinTenant({ ...wanted, role: 'MENTEE' as const, NOT: { email: { endsWith: '@erased.local' } } }, await tenantWhere(session)),
        select: CANDIDATE_SELECT,
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        take: PICK_LIMIT,
      });
      return NextResponse.json({ records: await withRealEmails(records) });
    }
    // `?dismissed=1`: the pairs somebody ruled out, so a wrong click can be undone.
    const dismissed = params.get('dismissed') === '1';
    const pairs = await scanDuplicatePairs(resolveOrgId(session), { dismissed });
    const people = new Map((await withRealEmails(pairs.flatMap((p) => [p.a, p.b]))).map((r) => [r.id, r.email]));
    const shown = <T extends { id: string; email: string }>(r: T): T => ({ ...r, email: people.get(r.id) ?? r.email });
    return NextResponse.json({ pairs: pairs.map((p) => ({ ...p, a: shown(p.a), b: shown(p.b) })) });
  });
}
