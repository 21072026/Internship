'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SavedDateInput } from '@/components/ui/SavedDateInput';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useLocale, useT } from '@/i18n/client';
import { useMay } from '@/lib/adminTierClient';
import { formatDay } from '@/lib/relativeTime';

/**
 * When to talk to somebody of the pool again (#834), moved in the list itself.
 * A new day is a new promise: the "contacted" mark goes, and the person is
 * written to on that day. The note stays.
 */
export function PoolDateField({ userId, day, note, name }: { userId: string; day: string; note: string | null; name: string }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const write = useAdminWrite();
  const may = useMay('user.write');
  const [busy, setBusy] = useState(false);
  if (!may) return <>{formatDay(day, locale)}</>;
  return (
    <SavedDateInput
      value={day}
      disabled={busy}
      aria-label={`${t.reEngagement.colWhen}: ${name}`}
      data-testid={`pool-date-${userId}`}
      className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      onSave={async (at) => {
        // An emptied field is not "out of the pool": that has its own button.
        if (!at) return router.refresh();
        setBusy(true);
        try {
          await write('/api/re-engagement', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, action: 'join', at, note }),
          });
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
