import { pageCard } from '@/lib/ogCard';

// Share card for /features (#1378) — the page's own title and subtitle.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return pageCard((t) => ({ title: t.featureCatalog.title, subtitle: t.featureCatalog.subtitle }));
}
