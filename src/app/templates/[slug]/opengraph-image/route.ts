import { renderCard } from '@/lib/ogCard';
import { getLocale, resolveRequestVertical } from '@/i18n/server';
import { findTemplate } from '@/lib/publicTemplates';

// Share card of a template: its own title and first sentence. An unknown slug,
// and the other product, get the generic brand card.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const template = findTemplate((await params).slug, (await resolveRequestVertical()) === 'MARKETING' ? 'marketing' : 'internship');
  if (!template) return renderCard(null);
  const copy = template.copy[await getLocale()];
  return renderCard({ title: copy.title, subtitle: copy.lead });
}
