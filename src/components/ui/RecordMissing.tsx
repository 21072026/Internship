'use client';

import Link from 'next/link';
import { FileX } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { useT } from '@/i18n/client';

/**
 * The page of ONE record that is not there (401/403/404, `closed` of
 * loadJson()): an old link, a bookmark, a record somebody deleted meanwhile. It
 * says so and leads back to the list. Not `LoadErrorCard`: trying again brings
 * nothing. One text for "deleted" and "not yours", because the API answers the
 * two alike on purpose.
 */
export function RecordMissing({ list }: { /** The list the record belongs to. */ list: string }) {
  const t = useT();
  return (
    <Card data-testid="record-missing">
      <div role="status" className="flex flex-col items-center gap-2 py-8 text-center">
        <FileX className="h-6 w-6 text-gray-400" aria-hidden="true" />
        <h1 className="font-medium text-gray-900 dark:text-gray-100">{t.common.recordMissing}</h1>
        <p className="max-w-md text-sm text-gray-500 dark:text-gray-400">{t.common.recordMissingHint}</p>
        <Link href={list} className="mt-2 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">{t.common.backToList}</Link>
      </div>
    </Card>
  );
}
