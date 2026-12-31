'use client';

import { PersonCsvImport } from '@/components/PersonCsvImport';
import { useT } from '@/i18n/client';

// The attribute-value import panel (#1920, part 2) on /admin/attributes.
export function AttributeValueImport({ onApplied }: { onApplied: () => void }) {
  const L = useT().orgAttributesAdmin.import;
  return (
    <PersonCsvImport
      labels={L}
      endpoint="/api/admin/attributes/import"
      noColumn={{ code: 'no_attribute_column', message: L.noAttributeColumn }}
      placeholder={'email,department,start_date\nada@example.com,Engineering,2024-03-01'}
      testId="attribute-import"
      className="mt-6 max-w-4xl"
      onApplied={onApplied}
    />
  );
}
