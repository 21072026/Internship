import Link from 'next/link';
import { Building2, CalendarPlus, FileText, ListChecks, Mail, UserPlus, type LucideIcon } from 'lucide-react';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { quickAddFor, type QuickAddId } from '@/lib/quickAdd';
import type { AdminTier } from '@/lib/authzRule';
import type { VerticalCapability } from '@/lib/verticals';

const ICONS: Record<QuickAddId, LucideIcon> = {
  lead: UserPlus, invite: Mail, company: Building2, role: FileText, meeting: CalendarPlus, todo: ListChecks,
};

/**
 * "New" beside the header search: the forms behind six different pages, one click
 * from anywhere. The words come from the layout, a server component.
 */
export function QuickAdd({ tier, capabilities, labels }: {
  tier: AdminTier | null | undefined;
  capabilities: readonly VerticalCapability[];
  labels: Record<QuickAddId | 'button', string>;
}) {
  const entries = quickAddFor(tier, capabilities);
  if (entries.length === 0) return null;
  return (
    <MoreMenu label={labels.button} testId="quick-add" inline showLabel>
      {entries.map(({ id, href }) => {
        const Icon = ICONS[id];
        return (
          <Link
            key={id}
            href={href}
            data-testid={`quick-add-${id}`}
            className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            <Icon className="h-4 w-4 text-gray-500 dark:text-gray-400" aria-hidden /> {labels[id]}
          </Link>
        );
      })}
    </MoreMenu>
  );
}
