'use client';

import { UpgradePrompt } from '@/components/UpgradePrompt';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';

// `title` is the page heading of a report page that is locked as a whole; the
// panel inside /admin/analytics passes none.
//
// The one locked-state panel for the premium analytics tier (#1442).
//
// Cohort comparison, source conversion and the cross-program benchmark share a
// single gate, so they get a single explanation. Before this, the tier being
// off was announced twice (a locked card inside CohortComparison and another
// inside ProgramBenchmark) while source conversion said nothing at all — and
// each of those cards learned it was locked by reading a 403 of its own.
//
// Since #1745 the explanation is the shared upgrade prompt: the feature, the
// plan that includes it with its published price, and the request.
export function PremiumAnalyticsLocked({ title, feature = 'ADVANCED_ANALYTICS' }: { title?: string; feature?: PremiumFeature }) {
  return (
    <div className="mt-6 space-y-2" data-testid="premium-analytics-locked">
      {title && <h1 className="mb-4 text-2xl font-bold text-gray-900 dark:text-gray-100">{title}</h1>}
      <UpgradePrompt gate={{ code: 'feature_locked', feature }} viewer="admin" />
    </div>
  );
}
