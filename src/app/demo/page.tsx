import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { redirect } from 'next/navigation';
import { FlaskConical, RotateCcw, ShieldOff } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical, urlLocale } from '@/i18n/server';
import { PublicShell } from '@/components/landing/PublicShell';
import { IS_DEMO_MODE, DEMO_PASSWORD, demoAccountsFor, demoUrl, liveDemoUrl, type DemoAccount } from '@/lib/demoMode';
import { localizeHref } from '@/lib/localePath';
import { campaignQuery } from '@/lib/inquiryAttribution';
import { productSiteUrl } from '@/lib/demoHandoff';
import { DemoRoleCards } from '@/components/landing/DemoRoleCards';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata((t) => ({ title: t.demo.title, description: t.demo.subtitle }), '/demo/opengraph-image');
}


export const dynamic = 'force-dynamic';

// Landing page for the public demo (#966): the sign-in identities, and an
// honest list of what the demo will not let you do.
//
// Off the demo deployment those accounts do not exist, so the address leads to
// where a demo is instead of a 404: "/demo" is what people type and what a
// slide or a business card says. The marketing product's demo is the request
// form on the landing, until the deployment names a live one (docs/DEMO.md).
export default async function DemoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const world = await resolveRequestVertical();
  const isMarketing = world === 'MARKETING';
  if (!IS_DEMO_MODE) {
    const lang = await urlLocale();
    if (!isMarketing) redirect(demoUrl('cta', { locale: lang }));
    redirect(liveDemoUrl(true, 'cta', lang) ?? localizeHref(`/${campaignQuery(await searchParams)}#demo`, lang));
  }
  const { t, locale } = await getServerDictionary();

  // A page written for one side (`/for-companies`) sends its reader to that side.
  const { role: asked } = await searchParams;
  const accounts = [...demoAccountsFor(isMarketing)].sort((a, b) => Number(b.role === asked) - Number(a.role === asked));

  // Null when the demo does not know its product's main site: then nothing leads there.
  const start = productSiteUrl(world, '/signup', locale, 'demo-page');
  const pricing = productSiteUrl(world, '/pricing', locale, 'demo-page');

  const roleLabel = (role: DemoAccount['role']) => t.demo.roles[role];

  return (
    <PublicShell breadcrumb={{ name: t.demo.title, path: '/demo' }}>
      <div className="max-w-3xl mx-auto px-4 pt-6 pb-12 sm:pt-12">
        <div className="flex items-center gap-3 mb-2">
          <FlaskConical className="h-7 w-7 text-amber-600" aria-hidden="true" />
          <h1 className="text-2xl font-bold sm:text-3xl text-gray-900">{t.demo.title}</h1>
        </div>
        <p className="text-gray-600 mb-5 sm:mb-8">{t.demo.subtitle}</p>

        <DemoRoleCards accounts={accounts.map((a) => ({ ...a }))} password={DEMO_PASSWORD} />

        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">{t.demo.credentialsTitle}</summary>
          <div className="mt-3">
            <div className="overflow-x-auto">
              <table data-testid="demo-credentials" className="w-full text-sm border border-gray-200 rounded-lg overflow-hidden">
                <thead className="bg-gray-50 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium text-gray-700">{t.demo.colRole}</th>
                    <th className="px-4 py-2 font-medium text-gray-700">{t.demo.colEmail}</th>
                    <th className="px-4 py-2 font-medium text-gray-700">{t.demo.colPassword}</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.email} className="border-t border-gray-200">
                      <td className="px-4 py-2 text-gray-700">{roleLabel(a.role)}</td>
                      <td className="px-4 py-2 font-mono text-gray-900">{a.email}</td>
                      <td className="px-4 py-2 font-mono text-gray-900">{DEMO_PASSWORD}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-gray-900 mb-2">
              <RotateCcw className="h-4 w-4 text-gray-500" aria-hidden="true" />
              {t.demo.resetTitle}
            </h2>
            <p className="text-sm text-gray-600">{t.demo.resetBody}</p>
          </div>
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-gray-900 mb-2">
              <ShieldOff className="h-4 w-4 text-gray-500" aria-hidden="true" />
              {t.demo.limitsTitle}
            </h2>
            <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1">
              <li>{t.demo.limitAccounts}</li>
              <li>{t.demo.limitEmail}</li>
              <li>{t.demo.limitUploads}</li>
            </ul>
          </div>
        </div>

        {start && pricing && <section className="mt-10 rounded-xl border border-gray-200 bg-white p-6" aria-labelledby="demo-own-data">
          <h2 id="demo-own-data" className="text-lg font-semibold text-gray-900">{t.demo.realAccount}</h2>
          <p className="mt-1 text-sm text-gray-600">{t.demo.realAccountBody}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <a
              href={start}
              data-testid="demo-own-data-cta"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              {t.demo.realAccountLink}
            </a>
            <a href={pricing} className="inline-flex min-h-[44px] items-center text-sm font-medium text-blue-700 underline hover:no-underline dark:text-blue-400">
              {t.demo.realAccountPricing}
            </a>
          </div>
        </section>}
      </div>
    </PublicShell>
  );
}
