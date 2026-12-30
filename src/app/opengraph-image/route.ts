import { headers } from 'next/headers';
import { pageCard, renderCard } from '@/lib/ogCard';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { snippet } from '@/lib/snippet';
import { tenantWelcomeFor } from '@/lib/tenantWelcome';

// Share card for the landing and every public page without a card of its own (#1378) — the page's own title and subtitle.
// On a tenant's own domain with a welcome written, that welcome.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const welcome = await tenantWelcomeFor(requestHostHeader(await headers()));
  if (welcome) return renderCard({ title: welcome.title, subtitle: snippet(welcome.body) ?? undefined }, { name: welcome.brandName, color: welcome.color });
  return pageCard((t) => ({ title: t.seo.homeTitle, subtitle: t.seo.homeDescription }));
}
