import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getServerDictionary } from '@/i18n/server';
import { tenantWhere } from '@/lib/tenantFilter';
import { programGrantsFor } from '@/lib/authzScope';
import { buildAcceptanceReport } from '@/lib/contributorTermsReport';
import { ContributorTermsReport } from '@/components/admin/ContributorTermsReport';
import { signInHere } from '@/lib/signInHere';

export const dynamic = 'force-dynamic';

// The due-diligence screen (#1027): who accepted which contributor terms, when,
// and for what. The admin layout already gates on ADMIN; the check is repeated
// here because this page reads every person's acceptance record, and a route
// that leaks that must not depend on a layout staying the way it is today.
export default async function AdminContributorTermsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect(await signInHere());
  if (session.user.role !== 'ADMIN') redirect('/');
  // An org-wide report with no programme to narrow by: a PROGRAM_ADMIN gets
  // nothing rather than everything (#1577).
  if ((await programGrantsFor(session.user)) !== null) redirect('/admin');

  const { t, locale } = await getServerDictionary();
  const c = t.contributorTerms;
  const a = t.contributorTermsAdmin;
  const { rows, versions } = await buildAcceptanceReport(await tenantWhere(session));

  const keyList = Object.entries(versions);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{a.title}</h1>
        <p className="text-gray-500 mt-1">{a.subtitle}</p>
        <p className="mt-2 text-xs text-gray-400">
          {keyList.length === 0 ? (
            c.noneConfigured
          ) : (
            <>
              {a.inForce}: {keyList.map(([k, v]) => `${k} v${v}`).join(' · ')}
              {' · '}
              <Link href="/contributor-terms" className="text-blue-600 underline">{a.readText}</Link>
            </>
          )}
        </p>
      </div>

      <ContributorTermsReport
        locale={locale}
        rows={rows.map((r) => ({ ...r, acceptedAt: r.acceptedAt ? r.acceptedAt.toISOString() : null }))}
        labels={{
          title: a.title,
          none: a.none,
          export: a.export,
          exportLocked: t.common.exportLocked,
          exportFailed: t.common.error,
          filterStatus: a.filterStatus,
          filterProject: a.filterProject,
          filterAll: a.filterAll,
          filterOpen: a.filterOpen,
          statusAccepted: a.statusAccepted,
          statusOutdated: a.statusOutdated,
          statusMissing: a.statusMissing,
          scopePlatform: c.scopePlatform,
          acceptedVersionShort: a.acceptedVersionShort,
          evidenceRecorded: a.evidenceRecorded,
          colName: a.colName,
          colEmail: a.colEmail,
          colRole: a.colRole,
          colScope: a.colScope,
          colTerms: a.colTerms,
          colCurrentVersion: a.colCurrentVersion,
          colAcceptedVersion: a.colAcceptedVersion,
          colAcceptedAt: a.colAcceptedAt,
          colStatus: a.colStatus,
          colEvidence: a.colEvidence,
        }}
      />
    </div>
  );
}
