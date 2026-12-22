import type { ColumnPaint } from '@/lib/boardColumnTone';

/**
 * A pipeline stage as a pill, wearing the board column's own paint
 * (`boardColumnPaint()`, #3976) so a record reads the same color on the board,
 * in a list and on its own page. The tint and the border only — no top bar.
 */
export function StageBadge({ label, paint, testId }: { label: string; paint: ColumnPaint; testId?: string }) {
  return (
    <span
      className={`ui-badge inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-100 ${paint.className}`}
      style={paint.style ? { backgroundColor: paint.style.backgroundColor, borderColor: paint.style.borderColor } : undefined}
      data-testid={testId}
    >
      {label}
    </span>
  );
}
