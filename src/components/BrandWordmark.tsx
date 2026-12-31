import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { BrandMark } from '@/components/BrandMark';
import { HydrationSlot } from '@/components/HydrationSlot';
import { authOptions } from '@/lib/auth';
import { getOrgBranding } from '@/lib/orgBranding';
import { shownLogoUrl } from '@/lib/logoUrl';
import { brandProductName, hostBrand } from '@/lib/hostBrand';
import { getServerDictionary } from '@/i18n/server';

// White-label app wordmark (#546): shows the signed-in user's tenant brand — its
// logo (if set) or the default graduation-cap icon, plus the brand name. Falls
// back to the product default ("Internship CRM") when the org has no branding or
// there's no org, so single-tenant chrome is unchanged. Self-resolving server
// component so layouts can drop it in with no prop threading.
//
// `href` (#4035): in a panel's chrome the wordmark is the way back to that
// panel's home — the link's name stays the brand's (WCAG 2.5.3), the hover title
// says where it goes.
type Props = { className?: string; oneLine?: boolean; href?: string };

export function BrandWordmark(props: Props) {
  return (
    <HydrationSlot>
      <Wordmark {...props} />
    </HydrationSlot>
  );
}

async function Wordmark({ className, oneLine = false, href }: Props) {
  const session = await getServerSession(authOptions);
  const orgId = session?.user?.orgId;
  // Signed out (no org) on a marketing host, the wordmark should read the
  // host's product name, not "Internship CRM" (#2498) — the host's brand
  // (#2936), else its vertical's default. A signed-in tenant's own brandName
  // always overrides this. INTERNSHIP resolves to the same default as before,
  // so single-tenant chrome is unchanged.
  const noOrgFallbackName = orgId ? undefined : brandProductName(await hostBrand());
  const brand = await getOrgBranding(orgId, noOrgFallbackName);
  const logoUrl = shownLogoUrl(brand.logoUrl);
  const content = (
    <span className={`flex items-center gap-2 min-w-0 ${logoUrl && !oneLine ? 'flex-wrap' : ''} ${className ?? ''}`}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored or inline tenant logo, not a local asset
        <img src={logoUrl} alt="" className="h-7 w-auto max-w-[150px] flex-shrink-0 object-contain" />
      ) : (
        <BrandMark className="h-7 w-7 flex-shrink-0 text-blue-600" />
      )}
      {/* Keep the mobile wordmark on one line; the regular sidebar/desktop
          wordmark may still wrap as before, and breaks a single word that is wider
          than the sidebar ("Berufsbildungszentrum" ran over the page beside it).
          Next to a wide uploaded logo the name moves below it once fewer than
          6rem are left. A name too long for the bar ends in
          an ellipsis instead of running under the bar's buttons — `shrink-0` let
          a long tenant name overlap the messages
          icon on a phone. A short name never reaches the limit, so it is not
          squeezed. */}
      <span className={`font-bold text-gray-900 dark:text-gray-100 min-w-0 ${oneLine ? 'truncate' : `break-words ${logoUrl ? 'grow basis-24' : ''}`}`} title={oneLine ? brand.name : undefined}>{brand.name}</span>
    </span>
  );
  if (!href) return content;
  const { t } = await getServerDictionary();
  return (
    <Link href={href} title={t.nav.dashboard} className="min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" data-testid="brand-home-link">
      {content}
    </Link>
  );
}
