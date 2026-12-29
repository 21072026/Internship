import type { Metadata } from 'next';
import { NotFoundLazy } from '@/components/landing/NotFoundLazy';
import { publicFooterFacts } from '@/components/landing/PublicFooter';
import { publicHeaderFacts } from '@/components/landing/PublicShell';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { verticalHasCapability } from '@/lib/verticals';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerDictionary();

  return {
    title: t.notFound.title,
    robots: {
      index: false,
      follow: false,
    },
  };
}

// WHOSE 404 IS THIS (#2475/#2457)? One deployment serves two products, and this
// page is where every wrong URL on either of them lands — including, since
// #2457, a marketing visitor who bookmarked /projects. Its three "doors" and the
// showcase link were the internship product's: /auth/register is the very button
// PublicShell suppresses on a marketing host (token-less sign-up would mint a
// MENTEE in the internship org, #2501), /apply-as-mentor and /for-companies are
// the nav entries #2500 removed there, and /projects is the route that just
// answered 404. So the page that says "this does not exist" offered four ways
// back into the other product, one of them a loop.
//
// Each door is gated by the thing that actually decides it, not by one blanket
// flag: the showcase link asks the same `projects` capability the showcase page
// itself asks, so the link and the page can never disagree.
//
// THIS RUNS ON EVERY PAGE, not only on a 404. Next puts the root not-found
// element into the payload of each route, so that a notFound() thrown later has
// something to show. While this file returned the whole public shell, every
// dashboard and every sign-in rendered a header, a footer and structured data
// that nobody saw, and sent them along: 13 to 14 KB per response. So it returns
// one client component with short props, and the markup exists only where a 404
// is really shown. Keep it that way: no server-rendered tree here
// (#4368; e2e/not-found.spec.ts checks that the sign-in page carries none).
export default async function NotFound() {
  const { t } = await getServerDictionary();
  const vertical = await resolveRequestVertical();

  return (
    <NotFoundLazy
      copy={{ title: t.notFound.title, description: t.notFound.description, backHome: t.notFound.backHome }}
      showcase={verticalHasCapability(vertical, 'projects') ? t.projects.title : null}
      header={await publicHeaderFacts()}
      footer={await publicFooterFacts()}
    />
  );
}
