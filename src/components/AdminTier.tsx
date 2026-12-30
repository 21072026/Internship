'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Eye, Lock } from 'lucide-react';
import { useT } from '@/i18n/client';
import { Card } from '@/components/ui/Card';
import { useAdminTier } from '@/lib/adminTierClient';
import { pageClosedForTier } from '@/lib/navLinks';

// What an admin with less than the whole organization is shown. Presentation
// only, like src/lib/adminTierClient.tsx: the API's 403 is the control.

/** One line on every admin page of a narrower tier: read-only, or limited to `scope`. */
export function AdminTierStrip({ scope }: { scope: string[] }) {
  const t = useT().adminTier;
  const tier = useAdminTier();
  if (tier === undefined || tier === 'ORG_ADMIN') return null;
  const text = tier === 'OBSERVER' ? t.observer : scope.length > 0 ? t.scoped.replace('{list}', () => scope.join(', ')) : t.noScope;
  return (
    <p
      data-testid="admin-tier-strip"
      className="no-print mb-4 flex items-start gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300"
    >
      <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

/** The page itself, or why it is closed: a page whose API refuses the whole tier is not opened to fail. */
export function AdminTierGate({ scope, children }: { scope: string[]; children: ReactNode }) {
  const t = useT().adminTier;
  const tier = useAdminTier();
  const pathname = usePathname() ?? '';
  // With nothing assigned every list is refused, so only the dashboard is left.
  const unassigned = tier === 'PROGRAM_ADMIN' && scope.length === 0 && pathname !== '/admin';
  if (!unassigned && !pageClosedForTier(pathname, tier)) return <>{children}</>;
  return (
    <Card data-testid="admin-tier-closed">
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <Lock className="h-8 w-8 text-gray-400" aria-hidden="true" />
        <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{t.closedTitle}</h1>
        <p className="max-w-md text-sm text-gray-600 dark:text-gray-300">{tier === 'OBSERVER' ? t.closedObserver : unassigned ? t.closedUnassigned : t.closedScoped}</p>
        <Link href="/admin" className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">{t.back}</Link>
      </div>
    </Card>
  );
}
