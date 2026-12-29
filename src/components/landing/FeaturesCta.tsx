import { PublicLink as Link } from '@/components/landing/PublicLink';
import { getServerDictionary } from '@/i18n/server';
import { demoFormOpen } from '@/lib/demoForm';

/** The next step at the end of /features: the same doors, in the same words, as the landing's closing band. */
export async function FeaturesCta({ marketing }: { marketing: boolean }) {
  const { t } = await getServerDictionary();
  const L = t.landing;
  const primary = marketing
    ? (await demoFormOpen()) ? { href: '/#demo', label: L.demoFormCta } : null
    : { href: '/auth/register', label: L.ctaMentee };
  const others = marketing
    ? [{ href: '/pricing', label: t.publicNav.pricing }]
    : [
        { href: '/apply-as-mentor', label: L.ctaMentor },
        { href: '/for-companies', label: L.ctaCompany },
        { href: '/signup', label: t.publicNav.startProgram },
      ];
  return (
    <section className="mt-14 rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-gray-800 dark:bg-gray-900" data-testid="features-cta">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.ctaTitle}</h2>
      <p className="mt-2 text-gray-600 dark:text-gray-300">{L.ctaSubtitle}</p>
      {primary && (
        <Link
          href={primary.href}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-700"
        >
          {primary.label}
        </Link>
      )}
      <p className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
        {others.map((o) => (
          <Link key={o.href} href={o.href} className="font-medium text-blue-600 hover:underline">{o.label}</Link>
        ))}
      </p>
    </section>
  );
}
