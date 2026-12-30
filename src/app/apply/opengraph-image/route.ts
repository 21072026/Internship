import { pageCard, renderCard } from '@/lib/ogCard';
import { requestVerticalHas } from '@/lib/verticalPage';

// Share card of every mentor's application link. The same for all of them: the
// page's share text never names the mentor, and neither does the picture.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await requestVerticalHas('mentorship'))) return renderCard(null);
  return pageCard((t) => ({ title: t.apply.title, subtitle: t.apply.shareDescription }));
}
