'use client';

import { DocumentsManager } from '@/components/DocumentsManager';
import { TemplatesLibrary } from '@/components/TemplatesLibrary';
import { May, useWholeOrg } from '@/lib/adminTierClient';
import { useT } from '@/i18n/client';
import { DocumentRequirementsAdmin } from '@/components/DocumentRequirementsAdmin';
import { DocumentReviewQueue } from '@/components/DocumentReviewQueue';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';

const TABS = ['templates', 'requirements'] as const;
/** The required documents are set for the whole organization. */
const SCOPED_TABS = ['templates'] as const;

export default function AdminDocumentsPage() {
  const wholeOrg = useWholeOrg();
  const tabs: readonly (typeof TABS)[number][] = wholeOrg ? TABS : SCOPED_TABS;
  const [tab, setTab] = useUrlTab(tabs);
  const t = useT();
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.documents.templates}</h1>
        <p className="text-gray-500 mt-1">{t.documents.templatesSubtitle}</p>
      </div>
      {/* The review steps waiting on this admin (#1859): above the tabs, and only when there are any. */}
      <May permission="content.read" wholeOrg><DocumentReviewQueue hideWhenEmpty /></May>
      <TabStrip
        variant="segment"
        className="mb-6"
        label={t.documents.templates}
        tabs={tabs.map((key) => ({ key, label: t.documents.adminTabs[key] }))}
        active={tab}
        onSelect={setTab}
        idPrefix="documents-tab"
      />
      <div role="tabpanel" aria-labelledby="documents-tab-templates" hidden={tab !== 'templates'}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
          {/* Curated, multilingual templates with preview + PDF/TXT/MD export. */}
          <TemplatesLibrary />
          {/* Custom uploaded templates (admin-managed). */}
          <DocumentsManager templates canUpload canDelete />
        </div>
      </div>
      <div role="tabpanel" aria-labelledby="documents-tab-requirements" hidden={tab !== 'requirements'}>
        {wholeOrg && <DocumentRequirementsAdmin />}
      </div>
    </div>
  );
}
