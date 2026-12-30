'use client';

import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';

// "The request failed" — never the same screen as "there is nothing here"
// (#1374, #861). A page whose load fails renders this instead of spinning its
// skeleton forever, and the button re-runs the same load.
export function LoadErrorCard({ onRetry, title, testId = 'load-error' }: {
  onRetry: () => void;
  /** The panel's heading, on a page where several can fail on their own. */
  title?: string;
  testId?: string;
}) {
  const t = useT();
  return (
    <Card className="mb-4" data-testid={testId}>
      <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
        {title && <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</p>}
        <p className="text-sm text-red-600 dark:text-red-400">{t.common.error}</p>
        <Button variant="outline" size="sm" onClick={onRetry} data-testid={`${testId}-retry`}>
          {t.errorBoundary.retry}
        </Button>
      </div>
    </Card>
  );
}

/**
 * The same answer inside a panel that keeps its heading and its form (#4198):
 * one line where the "nothing here yet" text would have stood.
 */
export function LoadErrorLine({ onRetry, testId = 'load-error' }: { onRetry: () => void; testId?: string }) {
  const t = useT();
  return (
    <div role="alert" className="mb-3 flex flex-wrap items-center gap-3" data-testid={testId}>
      <p className="text-sm text-red-600 dark:text-red-400">{t.common.error}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry} data-testid={`${testId}-retry`}>
        {t.errorBoundary.retry}
      </Button>
    </div>
  );
}
