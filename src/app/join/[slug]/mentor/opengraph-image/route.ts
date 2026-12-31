import { getCardDictionary } from '@/i18n/server';
import { interpolate } from '@/lib/interpolate';
import { openMentorLink } from '@/lib/joinLink';
import { renderCard } from '@/lib/ogCard';
import { brandForOrg } from '@/lib/orgBrand';

// Share card of a programme's mentor application link; the generic card while it is closed.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const programme = await openMentorLink((await params).slug);
  if (!programme) return renderCard(null);
  const [{ t }, brand] = await Promise.all([getCardDictionary(), brandForOrg(programme.orgId)]);
  return renderCard(
    { title: interpolate(t.applyMentor.titleFor, { programme: programme.name }), subtitle: t.seo.applyAsMentorDescription },
    { name: programme.name, color: brand.source === 'org' ? brand.themeColor : null },
  );
}
