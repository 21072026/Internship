import { PersonHoverCard } from '@/components/PersonHoverCard';
import { redirect } from 'next/navigation';
import { programGrantsFor } from '@/lib/authzScope';
import { programMenteeWhere } from '@/lib/programScopeRule';
import type { Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getServerDictionary } from '@/i18n/server';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { PoolDateField } from '@/components/admin/PoolDateField';
import { PoolRemoveButton } from '@/components/admin/PoolRemoveButton';
import { signInHere } from '@/lib/signInHere';

export const dynamic = 'force-dynamic';

// The re-engagement pool, soonest first (#834).
//
// Its own page rather than a third tab on /admin/candidates: "who are we
// writing to next" is a question asked on its own, on a different rhythm from
// browsing candidates, and these people were deliberately taken out of the
// aging report — giving them a place of their own is what keeps them visible
// rather than merely absent.
export default async function AdminReEngagementPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect(await signInHere());
  if (session.user.role !== 'ADMIN') redirect('/');

  const { t } = await getServerDictionary();
  const r = t.reEngagement;
  // Bound to the caller's org (#2356) instead of the hand-rolled
  // `...(orgId ? { orgId } : {})` this used to carry: that pattern is not
  // fail-closed — a null orgId under enforcement would have listed every
  // tenant's mentees. withTenantScope lets the central middleware inject the
  // filter — but that is a no-op while the flag is off, which it is in every
  // deployment, so this server component listed every tenant's pool (#2542
  // follow-up). The tenant is therefore also a hand-written conjunct.
  const tenant = await tenantWhere(session);
  // A PROGRAM_ADMIN sees the pool of its own programmes only (#1577).
  const grants = await programGrantsFor(session.user);
  const program = (grants ? programMenteeWhere(grants) : {}) as Prisma.UserWhereInput;
  const people = await withTenantScope(session, () => prisma.user.findMany({
    where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'MENTEE', reEngageAt: { not: null } }, program] }, tenant),
    orderBy: { reEngageAt: 'asc' },
    select: { id: true, fullName: true, email: true, reEngageAt: true, reEngageNote: true, reEngageNotifiedAt: true },
  }));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.nav.reEngagement}</h1>
        <p className="text-gray-500 mt-1 max-w-3xl">{r.consentHint}</p>
      </div>

      {people.length === 0 ? (
        <div data-testid="pool-empty" className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-10 text-center text-gray-400">
          {r.poolEmpty}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
          <table role="table" className="stack-table w-full text-sm" data-testid="pool-table">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-gray-200 dark:border-gray-800 text-left text-gray-500">
                <th role="columnheader" className="px-4 py-3 font-medium">{r.colWhen}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{t.contributorTermsAdmin.colName}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{r.colNote}</th>
                <td role="cell" className="px-4 py-3 font-medium text-right" />
              </tr>
            </thead>
            <tbody role="rowgroup">
              {people.map((p) => (
                <tr role="row" key={p.id} data-testid={`pool-row-${p.id}`} className="border-b border-gray-100 dark:border-gray-800/60 last:border-0">
                  <td role="cell" className="px-4 py-3 text-gray-600 dark:text-gray-300">
                    <PoolDateField userId={p.id} day={p.reEngageAt!.toISOString().slice(0, 10)} note={p.reEngageNote} name={p.fullName} />
                    {p.reEngageNotifiedAt && <span className="ml-2 text-xs text-green-600">· {r.notified}</span>}
                  </td>
                  <td role="cell" data-label={t.contributorTermsAdmin.colName} className="px-4 py-3">
                    <div className="font-medium text-gray-900 dark:text-gray-100"><PersonHoverCard personId={p.id} name={p.fullName} role="MENTEE" /></div>
                    <div className="text-xs text-gray-400">{p.email}</div>
                  </td>
                  <td role="cell" data-label={r.colNote} data-empty={p.reEngageNote == null || undefined} className="px-4 py-3 text-gray-500">{p.reEngageNote ?? '—'}</td>
                  <td role="cell" className="px-4 py-3 text-right">
                    <PoolRemoveButton userId={p.id} label={r.remove} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
