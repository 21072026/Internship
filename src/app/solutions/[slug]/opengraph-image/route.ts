import { renderCard } from '@/lib/ogCard';
import { getLocale, resolveRequestVertical } from '@/i18n/server';
import { findSolution } from '@/lib/solutions';

// Share card of a solution page (#1378): its own title and first sentence.
// Another product's slug gets the generic brand card, like its page's 404.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const solution = findSolution(slug, (await resolveRequestVertical()) === 'MARKETING' ? 'marketing' : 'internship');
  if (!solution) return renderCard(null);
  const copy = solution.copy[await getLocale()];
  return renderCard({ title: copy.title, subtitle: copy.lead });
}
