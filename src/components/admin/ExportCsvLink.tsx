'use client';

import { Download } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useMay } from '@/lib/adminTierClient';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';
import { ExportLockedNote } from './ExportLockedNote';

/**
 * An admin list as a CSV file (`/api/admin/export/<dataset>`). `qs` is the list's
 * own query, so the file holds what the filters show, every page of it. Without
 * the plan's export the reason stands where the link would: the link itself
 * would open a page of JSON.
 */
export function ExportCsvLink({ dataset, qs }: { dataset: 'placements' | 'requisitions' | 'offers' | 'mentorships' | 'company-inquiries' | 'mentors' | 'users' | 'agreements' | 'projects' | 'form-answers' | 'group-session'; qs: string }) {
  const t = useT();
  const mayExport = useMay('audit.export');
  const entitlements = useAnalyticsEntitlements();
  if (!mayExport || !entitlements) return null;
  if (!entitlements.reportExport) return <div className="w-64 max-w-full"><ExportLockedNote /></div>;
  return (
    <a
      href={`/api/admin/export/${dataset}${qs ? `?${qs}` : ''}`}
      download
      className="inline-flex print:hidden min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
      data-testid={`${dataset}-export`}
    >
      <Download className="h-4 w-4" aria-hidden />
      {t.common.exportCsv}
    </a>
  );
}
