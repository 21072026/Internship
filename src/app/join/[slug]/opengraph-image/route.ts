import { getCardDictionary } from '@/i18n/server';
import { interpolate } from '@/lib/interpolate';
import { openJoinLink } from '@/lib/joinLink';
import { renderCard } from '@/lib/ogCard';
import { brandForOrg } from '@/lib/orgBrand';

// Share card of a programme's sign-up link: it speaks for the programme, on
// whichever host the link was opened. A link that is not open gets the generic
// card, like its page's 404.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const programme = await openJoinLink((await params).slug);
  if (!programme) return renderCard(null);
  const [{ t }, brand] = await Promise.all([getCardDictionary(), brandForOrg(programme.orgId)]);
  return renderCard(
    { title: interpolate(t.auth.joinTitle, { programme: programme.name }), subtitle: t.auth.joinDescription },
    { name: programme.name, color: brand.source === 'org' ? brand.themeColor : null },
  );
}
