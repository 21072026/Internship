import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { ActivityReportList } from '@/components/ActivityReportList';
import type { MenteeActivity } from '@/lib/activityReport';
import type { Dictionary } from '@/i18n/dictionaries';

const RANGES = [1, 7, 30] as const;

// Presentational, server-rendered report body shared by the mentor and admin
// activity pages. `basePath` is where the range links point (?days=…).
export function ActivityReportView({
  items,
  days,
  basePath,
  subtitle,
  t,
}: {
  items: MenteeActivity[];
  days: number;
  basePath: string;
  subtitle: string;
  t: Dictionary;
}) {
  const a = t.activityReport;

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{a.title}</h1>
          <p className="text-gray-500 mt-1">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700 p-1 self-start">
          {RANGES.map((d) => (
            <Link
              key={d}
              href={`${basePath}?days=${d}`}
              className={`px-3 py-1.5 rounded-md text-sm ${
                days === d ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
            >
              {(a.range as Record<string, string>)[`d${d}`]}
            </Link>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <Card><p className="text-center py-10 text-gray-400">{a.noData}</p></Card>
      ) : (
        <ActivityReportList items={items} />
      )}
      <p className="text-xs text-gray-400 mt-4">{a.privacyNote}</p>
    </div>
  );
}
