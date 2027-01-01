'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArchiveRestore } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { May } from '@/lib/adminTierClient';
import { Button } from '@/components/ui/Button';

/** On a company's page: it is in the archive, and the way back. */
export function ArchivedCompanyNotice({ companyId }: { companyId: string }) {
  const a = useT().companiesPage.archiving;
  const write = useAdminWrite();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    try {
      const res = await write(`/api/companies/${companyId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: false }),
      });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700 dark:border-gray-700 dark:text-gray-300" data-testid="company-archived">
      <p>{a.notice}</p>
      <May permission="company.write">
        <Button size="sm" variant="outline" loading={busy} onClick={() => void restore()} data-testid="company-restore">
          <ArchiveRestore className="h-4 w-4" aria-hidden />
          {a.restoreIt}
        </Button>
      </May>
    </div>
  );
}
