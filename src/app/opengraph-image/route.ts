import { pageCard } from '@/lib/ogCard';

// Share card for the landing and every public page without a card of its own (#1378) — the page's own title and subtitle.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return pageCard((t) => ({ title: t.seo.homeTitle, subtitle: t.seo.homeDescription }));
}
