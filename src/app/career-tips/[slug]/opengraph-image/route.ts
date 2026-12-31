import { renderCard } from '@/lib/ogCard';
import { getLocale, resolveRequestVertical } from '@/i18n/server';
import { findTip } from '@/lib/careerTips';

// Share card of a career tip: its own title and the line under it. An unknown
// slug, and the other product, get the generic brand card.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const tip = (await resolveRequestVertical()) === 'MARKETING' ? null : findTip((await params).slug);
  if (!tip) return renderCard(null);
  const copy = tip.content[await getLocale()];
  return renderCard({ title: copy.subject, subtitle: copy.preheader ?? copy.intro });
}
