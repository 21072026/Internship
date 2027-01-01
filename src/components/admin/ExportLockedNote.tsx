'use client';

import Link from 'next/link';
import { useT } from '@/i18n/client';
import { useMay } from '@/lib/adminTierClient';

/**
 * Why an export button is grey, in words on the page: a `title` on a disabled
 * button is not readable on a phone. Whoever may change the plan gets the way to it.
 */
export function ExportLockedNote({ className = '' }: { className?: string }) {
  const t = useT();
  const mayAsk = useMay('org.settings.write');
  return (
    // Fills the row its buttons make, without widening it: they stay beside the title.
    <p className={`w-0 min-w-full print:hidden text-xs text-gray-500 dark:text-gray-400 ${className}`} data-testid="export-locked-note">
      {t.common.exportLocked}{' '}
      {mayAsk && <Link href="/admin/billing" className="text-blue-600 underline dark:text-blue-400">{t.upgrade.openBilling}</Link>}
    </p>
  );
}
