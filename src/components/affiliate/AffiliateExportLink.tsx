'use client';

import { Download } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';

/**
 * The filtered list as a CSV file (src/lib/affiliateAdminExport.ts). `qs` is the
 * list's own query, so the file holds what the screen lists, every page of it.
 * The server enforces the plan; without it the reason stands where the link would.
 */
export function AffiliateExportLink({ dataset, qs }: { dataset: 'affiliate-commissions' | 'affiliate-payments' | 'affiliate-payouts'; qs: string }) {
  const t = useT();
  const entitlements = useAnalyticsEntitlements();
  if (!entitlements) return null;
  if (!entitlements.reportExport) return <p className="text-xs text-gray-500" data-testid="affiliate-export-locked">{t.common.exportLocked}</p>;
  return (
    <a
      href={`/api/admin/export/${dataset}${qs ? `?${qs}` : ''}`}
      download
      className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
      data-testid="affiliate-export"
    >
      <Download className="h-4 w-4" aria-hidden />
      {t.affiliateList.exportCsv}
    </a>
  );
}
