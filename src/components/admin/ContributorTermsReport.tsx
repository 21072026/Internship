'use client';

import { PersonHoverCard } from '@/components/PersonHoverCard';
import { useMemo, useState } from 'react';
import { useT } from '@/i18n/client';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { matchesSearch } from '@/lib/searchText';
import { knownValue } from '@/lib/listUrlState';
import { useListState } from '@/lib/useListState';
import { Download, ShieldCheck, ShieldAlert, ShieldX } from 'lucide-react';
import { Select } from '@/components/ui/Select';
import { formatDate } from '@/lib/relativeTime';
import type { AcceptanceStatus } from '@/lib/contributorTermsReport';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';
import { useMay } from '@/lib/adminTierClient';
import { sendRequest } from '@/lib/sendRequest';
import { NoMatches } from '@/components/ui/NoMatches';

export interface ReportRowDTO {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  projectId: string | null;
  projectName: string | null;
  termsKey: string;
  currentVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  status: AcceptanceStatus;
  evidence: boolean;
}

const STATUS_STYLE: Record<AcceptanceStatus, string> = {
  accepted: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  outdated: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  missing: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};
const STATUS_ICON: Record<AcceptanceStatus, typeof ShieldCheck> = {
  accepted: ShieldCheck,
  outdated: ShieldAlert,
  missing: ShieldX,
};

export function ContributorTermsReport({
  rows,
  locale,
  labels,
}: {
  rows: ReportRowDTO[];
  locale: string;
  labels: Record<string, string>;
}) {
  const t = useT();
  const { values, set } = useListState({ status: 'all', project: 'all', search: '' });
  const status = knownValue(values.status, ['all', 'open', 'missing', 'outdated', 'accepted'] as const, 'all');
  const { project, search } = values;

  const projects = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rows) if (r.projectId && r.projectName) seen.set(r.projectId, r.projectName);
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  // "open" is the working filter: everything still owed, whether it was
  // never accepted or was accepted against wording that no longer governs.
  const matches = (r: ReportRowDTO) =>
    !(status === 'open' ? r.status === 'accepted' : status !== 'all' && r.status !== status) &&
    !(project === 'platform' ? r.projectId !== null : project !== 'all' && r.projectId !== project) &&
    matchesSearch(search, [r.fullName, r.email]);
  const filtered = useMemo(
    () => rows.filter(matches),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `matches` reads exactly these
    [rows, status, project, search]
  );
  useFilterAnnouncement(search || status !== 'all' || project !== 'all' ? resultCountMessage(t.a11y, filtered.length) : null);
  // REPORT_EXPORT (#1740): the button reflects it, the export route enforces it.
  const entitlements = useAnalyticsEntitlements();
  const mayExport = useMay('audit.export');
  const canExport = entitlements?.reportExport === true;
  const [exportError, setExportError] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      accepted: rows.filter((r) => r.status === 'accepted').length,
      outdated: rows.filter((r) => r.status === 'outdated').length,
      missing: rows.filter((r) => r.status === 'missing').length,
    }),
    [rows]
  );

  const statusLabel = (s: AcceptanceStatus) =>
    ({ accepted: labels.statusAccepted, outdated: labels.statusOutdated, missing: labels.statusMissing })[s];

  // The file's rows come from the export route, not from the props this
  // screen was rendered with — the server is where the gate lives.
  const download = async () => {
    setExportError(null);
    const res = await sendRequest('/api/admin/export/contributor-terms');
    if (!res.ok) {
      setExportError(res.status === 403 ? labels.exportLocked : labels.exportFailed);
      return;
    }
    const fresh = ((await res.json()).rows as ReportRowDTO[]).filter(matches);
    const { exportXlsx } = await import('@/lib/excel');
    await exportXlsx(
      `contributor-terms-${new Date().toISOString().slice(0, 10)}.xlsx`,
      [
        labels.colName, labels.colEmail, labels.colRole, labels.colScope, labels.colTerms,
        labels.colCurrentVersion, labels.colAcceptedVersion, labels.colAcceptedAt,
        labels.colStatus, labels.colEvidence,
      ],
      fresh.map((r) => [
        r.fullName, r.email, r.role,
        r.projectName ?? labels.scopePlatform,
        r.termsKey, r.currentVersion, r.acceptedVersion ?? '',
        r.acceptedAt ? formatDate(new Date(r.acceptedAt), locale) : '',
        statusLabel(r.status),
        // The evidence column says whether a record exists, never what it holds.
        r.evidence ? labels.evidenceRecorded : '',
      ]),
      'Contributor terms'
    );
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {(rows.length > 8 || search) && (
          <input type="search" value={search} onChange={(e) => set({ search: e.target.value })} aria-label={t.common.searchPerson} placeholder={t.common.searchPerson} data-testid="terms-report-search" className="block w-full sm:w-56 rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-900" />
        )}
        <div className="w-full sm:w-56"><Select
          label={labels.filterStatus}
          data-testid="terms-report-status"
          value={status}
          onChange={(e) => set({ status: e.target.value })}
          options={[
            { value: 'all', label: labels.filterAll },
            { value: 'open', label: `${labels.filterOpen} (${counts.outdated + counts.missing})` },
            { value: 'missing', label: `${labels.statusMissing} (${counts.missing})` },
            { value: 'outdated', label: `${labels.statusOutdated} (${counts.outdated})` },
            { value: 'accepted', label: `${labels.statusAccepted} (${counts.accepted})` },
          ]} /></div>
        <div className="w-full sm:w-56"><Select
          label={labels.filterProject}
          data-testid="terms-report-project"
          value={project}
          onChange={(e) => set({ project: e.target.value })}
          options={[
            { value: 'all', label: labels.filterAll },
            { value: 'platform', label: labels.scopePlatform },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]} /></div>
        {mayExport && (
        <button
          type="button"
          onClick={download}
          data-testid="terms-report-export"
          disabled={filtered.length === 0 || !canExport}
          title={entitlements && !canExport ? labels.exportLocked : undefined}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 dark:border-gray-700 px-3 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40"
        >
          <Download className="h-4 w-4" />
          {labels.export}
        </button>
        )}
      </div>
      {mayExport && (exportError || (entitlements && !canExport)) && (
        <p className="mb-4 text-xs text-gray-500" data-testid="terms-report-export-note">{exportError ?? labels.exportLocked}</p>
      )}

      {filtered.length === 0 && rows.length > 0 ? (
        <NoMatches onClear={() => { set({ status: 'all', project: 'all', search: '' }); }} />
      ) : filtered.length === 0 ? (
        <div
          data-testid="terms-report-empty"
          className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-10 text-center text-gray-400"
        >
          {labels.none}
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label={labels.title} className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
          <table role="table" className="stack-table w-full text-sm" data-testid="terms-report-table">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-gray-200 dark:border-gray-800 text-left text-gray-500">
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colName}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colScope}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colTerms}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colAcceptedAt}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colStatus}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{labels.colEvidence}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {filtered.map((r) => {
                const Icon = STATUS_ICON[r.status];
                return (
                  <tr role="row"
                    key={`${r.userId}-${r.termsKey}-${r.projectId ?? 'platform'}`}
                    data-testid={`terms-report-row-${r.userId}-${r.projectId ?? 'platform'}`}
                    className="border-b border-gray-100 dark:border-gray-800/60 last:border-0"
                  >
                    <td role="cell" className="px-4 py-3">
                      <div className="font-medium text-gray-900 dark:text-gray-100"><PersonHoverCard personId={r.userId} name={r.fullName} role={r.role} /></div>
                      <div className="text-xs text-gray-400">{r.email}</div>
                    </td>
                    <td role="cell" data-label={labels.colScope} className="px-4 py-3 text-gray-600 dark:text-gray-300">
                      {r.projectName ?? labels.scopePlatform}
                    </td>
                    <td role="cell" data-label={labels.colTerms} className="px-4 py-3 text-gray-600 dark:text-gray-300">
                      {r.termsKey} v{r.currentVersion}
                      {r.status === 'outdated' && (
                        <span className="ml-1 text-xs text-amber-600">({labels.acceptedVersionShort} v{r.acceptedVersion})</span>
                      )}
                    </td>
                    <td role="cell" data-label={labels.colAcceptedAt} data-empty={r.acceptedAt == null || undefined} className="px-4 py-3 text-gray-600 dark:text-gray-300">
                      {r.acceptedAt ? formatDate(new Date(r.acceptedAt), locale) : '—'}
                    </td>
                    <td role="cell" data-label={labels.colStatus} className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}>
                        <Icon className="h-3.5 w-3.5" />
                        {statusLabel(r.status)}
                      </span>
                    </td>
                    <td role="cell" data-label={labels.colEvidence} data-empty={!r.evidence || undefined} className="px-4 py-3 text-xs text-gray-500">
                      {r.evidence ? labels.evidenceRecorded : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
