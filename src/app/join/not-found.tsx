import { NotFoundLazy } from '@/components/landing/NotFoundLazy';
import { publicFooterFacts } from '@/components/landing/PublicFooter';
import { publicHeaderFacts } from '@/components/landing/PublicShell';
import { getServerDictionary } from '@/i18n/server';

/** One answer for an unknown link and a closed one, so it says nothing about an organization. */
export default async function JoinNotFound() {
  const { t } = await getServerDictionary();
  return (
    <NotFoundLazy
      copy={{ title: t.auth.joinClosedTitle, description: t.auth.joinClosed, backHome: t.notFound.backHome }}
      // Registering here would open an account in another organization.
      forward={{ href: '/auth/signin', label: t.auth.signinLink }}
      offerDoors={false}
      showcase={null}
      header={{ ...(await publicHeaderFacts()), showRegister: false }}
      footer={await publicFooterFacts()}
    />
  );
}
