import { headers } from 'next/headers';
import { NotFoundLazy } from '@/components/landing/NotFoundLazy';
import { publicFooterFacts } from '@/components/landing/PublicFooter';
import { publicHeaderFacts } from '@/components/landing/PublicShell';
import { getServerDictionary } from '@/i18n/server';
import { employerOrgId, hasEmployerDirectory } from '@/lib/employerPageStore';

/**
 * A role that was filled or closed, or a company that withdrew its page: the
 * link was shared or stands in a search engine, and its reader is looking for a
 * role. Same screen and same 404 as everywhere else, with the open roles as the
 * way on. Short props only, for the reason given in src/app/not-found.tsx.
 */
export default async function EmployerNotFound() {
  const { t } = await getServerDictionary();
  const listed = await hasEmployerDirectory(await employerOrgId(await headers()));
  return (
    <NotFoundLazy
      copy={{ title: t.notFound.title, description: listed ? t.employerPage.gone : t.notFound.description, backHome: t.notFound.backHome }}
      forward={listed ? { href: '/employers', label: t.employerPage.directoryTitle } : undefined}
      showcase={null}
      header={await publicHeaderFacts()}
      footer={await publicFooterFacts()}
    />
  );
}
