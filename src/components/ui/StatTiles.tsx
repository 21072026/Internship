import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';

const TONES = {
  blue: ['bg-blue-100', 'text-blue-600'],
  green: ['bg-green-100', 'text-green-600'],
  purple: ['bg-purple-100', 'text-purple-600'],
  amber: ['bg-amber-100', 'text-amber-600'],
} as const;

export interface StatTile {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  value: number;
  label: string;
  href?: string;
  testId?: string;
}

/**
 * The three numbers at the top of a dashboard. From `sm` up: icon beside the
 * figure, as they always were. On a phone they share one row without the icon:
 * stacked, they pushed the list they count a whole screen down.
 */
export function StatTiles({ tiles }: { tiles: StatTile[] }) {
  return (
    <div className="mb-8 grid grid-cols-3 gap-2 sm:gap-6">
      {tiles.map(({ icon: Icon, tone, value, label, href, testId }) => {
        const [box, ink] = TONES[tone];
        const body = (
          <>
            <div className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl sm:flex ${box}`}>
              <Icon className={`h-6 w-6 ${ink}`} aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="text-2xl font-bold text-gray-900">{value}</p>
              <p className="hyphens-auto break-words text-xs text-gray-500 sm:text-sm">{label}</p>
            </div>
          </>
        );
        return (
          <Card key={label} className="p-3 sm:p-6">
            {href ? (
              <Link href={href} className="flex items-center gap-4" data-testid={testId}>{body}</Link>
            ) : (
              <div className="flex items-center gap-4" data-testid={testId}>{body}</div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
