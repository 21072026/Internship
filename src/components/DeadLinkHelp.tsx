'use client';

import Link from 'next/link';
import { useT } from '@/i18n/client';

/**
 * What to do with a mailed link that no longer works. The page says which link
 * it is; this says the next step, for a reader who may have no account here.
 */
export function DeadLinkHelp({ expired = false }: { expired?: boolean }) {
  const t = useT();
  return (
    <div className="mt-3 text-sm text-gray-600 dark:text-gray-300" data-testid="dead-link-help">
      <p>{expired ? t.linkHelp.expired : t.linkHelp.incomplete}</p>
      <Link href="/" className="mt-3 inline-flex min-h-[44px] items-center font-medium text-blue-600 hover:underline">
        {t.linkHelp.home}
      </Link>
    </div>
  );
}
