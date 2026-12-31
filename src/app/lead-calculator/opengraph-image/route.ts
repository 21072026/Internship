import { renderCard } from '@/lib/ogCard';
import { getLocale, resolveRequestVertical } from '@/i18n/server';
import { LEAD_CALCULATOR } from '@/lib/leadCalculatorCopy';

// Share card of the lead calculator; the other product gets the generic brand card.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if ((await resolveRequestVertical()) !== 'MARKETING') return renderCard(null);
  const copy = LEAD_CALCULATOR[await getLocale()];
  return renderCard({ title: copy.title, subtitle: copy.lead });
}
