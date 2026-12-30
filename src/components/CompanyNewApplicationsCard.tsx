'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';

const SHOWN = 5;

interface NewApplication {
  id: string;
  createdAt: string;
  mentee: { id: string; fullName: string };
  requisition: { id: string; title: string };
}

/**
 * Applications nobody at the company has moved yet, on its first screen. The
 * candidate list below holds only people the programme linked, so a company
 * whose first applicant had just arrived read "no candidates". Silent when none.
 */
export function CompanyNewApplicationsCard() {
  const t = useT();
  const c = t.company;
  const [data, setData] = useState<{ applications: NewApplication[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    void loadJson<{ applications: NewApplication[]; total: number }>(`/api/company/applications?stage=APPLIED&pageSize=${SHOWN}`).then((got) => {
      if (got.state === 'failed') setFailed(true);
      else setData(got.state === 'ok' ? got.data : null);
    });
  }, []);
  useEffect(() => load(), [load]);

  if (failed) return <div className="mb-6"><LoadErrorCard onRetry={load} testId="company-new-applications-error" /></div>;
  if (!data || data.applications.length === 0) return null;

  return (
    <Card className="mb-6" data-testid="company-new-applications">
      <CardHeader>
        <CardTitle>{c.newApplications} ({data.total})</CardTitle>
      </CardHeader>
      <ul className="divide-y divide-gray-50 dark:divide-gray-800">
        {data.applications.map((a) => (
          <li key={a.id}>
            <Link
              href={`/company/requisitions/${a.requisition.id}`}
              className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
              data-testid={`company-new-application-${a.id}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{a.mentee.fullName}</span>
                <span className="block truncate text-xs text-gray-600 dark:text-gray-400">
                  {a.requisition.title} · <RelativeTime date={a.createdAt} />
                </span>
              </span>
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {data.total > data.applications.length && (
        <Link href="/company/requisitions" className="mt-3 inline-block text-sm text-blue-600 hover:underline dark:text-blue-400">{c.allRequisitions}</Link>
      )}
    </Card>
  );
}
