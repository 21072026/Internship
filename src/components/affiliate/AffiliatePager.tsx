import { Button } from '@/components/ui/Button';
import { interpolate } from '@/lib/interpolate';

/** Previous / next under an affiliate admin list; nothing when there is one page. */
export function AffiliatePager({ page, pages, labels, onPage }: {
  page: number;
  pages: number;
  labels: { prev: string; next: string; page: string };
  onPage: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-2 text-sm">
      <Button type="button" size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>{labels.prev}</Button>
      <span>{interpolate(labels.page, { page: String(page), pages: String(pages) })}</span>
      <Button type="button" size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>{labels.next}</Button>
    </div>
  );
}
