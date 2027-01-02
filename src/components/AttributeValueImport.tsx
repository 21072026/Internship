'use client';

import { PersonCsvImport } from '@/components/PersonCsvImport';
import { useT } from '@/i18n/client';
import type { AttributeTarget } from '@/lib/orgAttributesRule';

// The attribute-value import panel (#1920, part 2) on /admin/attributes: one
// for the attributes of people, one for those of companies.
export function AttributeValueImport({ target, onApplied }: { target: AttributeTarget; onApplied: () => void }) {
  const L = useT().orgAttributesAdmin.import;
  const company = target === 'COMPANY';
  return (
    <PersonCsvImport
      labels={company ? { ...L, title: L.companyTitle, hint: L.companyHint, reasons: { ...L.reasons, ...L.companyReasons } } : L}
      endpoint={`/api/admin/attributes/import${company ? '?target=COMPANY' : ''}`}
      noColumn={{ code: 'no_attribute_column', message: L.noAttributeColumn }}
      placeholder={company ? 'company,region,segment\nAcme Sales,North,A' : 'email,department,start_date\nada@example.com,Engineering,2024-03-01'}
      testId={company ? 'company-attribute-import' : 'attribute-import'}
      className="mt-6 max-w-4xl"
      onApplied={onApplied}
    />
  );
}
