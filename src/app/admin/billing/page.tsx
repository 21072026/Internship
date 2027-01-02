'use client';

import { type ComponentType } from 'react';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { useT } from '@/i18n/client';
import { BillingPlanTab } from '@/components/billing/BillingPlanTab';
import { BillingFeaturesTab } from '@/components/billing/BillingFeaturesTab';
import { BillingUsageTab } from '@/components/billing/BillingUsageTab';
import { OrgBillingProvider } from '@/components/billing/OrgBillingContext';

// The tenant's own bill (#1739). A TABBED SHELL on purpose: the plan / meter /
// history tab is the first, #1734 added the included-features tab, and #1763
// adds the usage tab here. Adding a tab is one entry in TABS plus one
// component; nothing else in this file changes. The bill itself
// (GET /api/org/billing, which takes no orgId and answers only for the
// caller's own organisation) is fetched ONCE, by OrgBillingProvider, and every
// tab reads it from there — a tab with data of its own fetches that itself.

type TabKey = 'plan' | 'features' | 'usage';

// A tab may switch to another one (the usage tab's over-limit CTA opens the
// plan tab, where the plan-change request lives).
const TABS: { key: TabKey; Component: ComponentType<{ goTo: (tab: TabKey) => void }> }[] = [
  { key: 'plan', Component: BillingPlanTab },
  { key: 'features', Component: BillingFeaturesTab },
  { key: 'usage', Component: BillingUsageTab },
];

const TAB_KEYS = TABS.map((x) => x.key);

export default function AdminBillingPage() {
  const t = useT();
  const [tab, setTab] = useUrlTab(TAB_KEYS);
  const Active = (TABS.find((x) => x.key === tab) ?? TABS[0]).Component;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.billing.title}</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">{t.billing.subtitle}</p>
      </div>

      <TabStrip variant="segment" label={t.billing.title} tabs={TABS.map(({ key }) => ({ key, label: t.billing.tabs[key] }))} active={tab} onSelect={setTab} idPrefix="billing-tab" className="mb-4" />

      <OrgBillingProvider>
        <div role="tabpanel" data-testid={`billing-panel-${tab}`}>
          <Active goTo={setTab} />
        </div>
      </OrgBillingProvider>
    </div>
  );
}
