import type { Metadata } from 'next';
import { ArrowRight, X } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { isChatPlatformEnabled } from '@/lib/chat/config';
import { demoFormOpen } from '@/lib/demoForm';
import { isGoogleCalendarConfigured } from '@/lib/googleCalendar';
import { inboundEmailDomain } from '@/lib/inboundDomain';
import { INTEGRATION_GROUPS, INTEGRATION_LABELS, integrationsFor, type IntegrationNeed } from '@/lib/integrationsPage';
import { isMicrosoftCalendarConfigured } from '@/lib/microsoftCalendar';
import { pageMetadata } from '@/lib/pageMetadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const labels = INTEGRATION_LABELS[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: `${labels.nav}: ${labels.title}`, description: labels.description }), '/integrations/opengraph-image');
}

/** Read per request: what this installation is set up for today. */
const READY: Record<IntegrationNeed, () => boolean> = {
  google: isGoogleCalendarConfigured,
  microsoft: isMicrosoftCalendarConfigured,
  slack: () => isChatPlatformEnabled('SLACK'),
  teams: () => isChatPlatformEnabled('TEAMS'),
  inboundMail: () => inboundEmailDomain() !== null,
};

// /integrations — what the product connects to, for both products.
export default async function IntegrationsPage() {
  const isMarketing = (await resolveRequestVertical()) === 'MARKETING';
  const { locale, t } = await getServerDictionary();
  const labels = INTEGRATION_LABELS[locale];
  const shown = integrationsFor(isMarketing ? 'marketing' : 'internship').map((i) => ({ ...i, ready: !i.needs || READY[i.needs]() }));
  const cta = isMarketing
    ? (await demoFormOpen()) && { href: '/#demo', label: t.landing.demoFormCta }
    : { href: '/signup', label: t.publicNav.startProgram };

  return (
    <PublicShell breadcrumb={{ name: labels.nav, path: '/integrations' }}>
      <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20" data-testid="integrations">
        <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{labels.title}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-gray-600">{labels.lead}</p>

        {INTEGRATION_GROUPS.map((group) => (
          <section key={group} className="mt-12">
            <h2 className="text-2xl font-bold tracking-tight text-gray-900">{labels.groups[group]}</h2>
            <ul className="mt-5 grid gap-5 sm:grid-cols-2">
              {shown.filter((i) => i.group === group).map((i) => (
                <li key={i.key} className="rounded-2xl border border-gray-200 bg-white p-6" data-testid={`integration-${i.key}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="font-semibold text-gray-900">{i.copy[locale].t}</h3>
                    {!i.ready && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">{labels.onRequest}</span>}
                  </div>
                  <p className="mt-2 leading-relaxed text-gray-600">{i.copy[locale].d}</p>
                  {i.href && (
                    <PublicLink href={i.href} className="mt-3 inline-flex min-h-[44px] items-center gap-2 font-medium text-blue-600 hover:underline" aria-label={`${labels.details}: ${i.copy[locale].t}`}>
                      {labels.details} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </PublicLink>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-gray-600">
          {shown.some((i) => !i.ready) && `${labels.onRequestNote} `}
          {labels.planNote}{!isMarketing && ` ${labels.exportNote}`}
        </p>

        <section className="mt-14" data-testid="integrations-missing">
          <h2 className="text-2xl font-bold tracking-tight text-gray-900">{labels.missingTitle}</h2>
          <ul className="mt-5 max-w-3xl space-y-3">
            {labels.missing.map((line) => (
              <li key={line} className="flex gap-3 leading-relaxed text-gray-600">
                <X className="mt-1 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-14 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-bold text-gray-900">{labels.ask}</h2>
          <p className="mt-2 max-w-3xl leading-relaxed text-gray-600">{labels.askBody}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            {cta && <PublicLink href={cta.href} className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 font-medium text-white hover:bg-blue-700">{cta.label}</PublicLink>}
            <PublicLink href="/imprint" className="inline-flex min-h-[44px] items-center font-medium text-blue-600 hover:underline">{labels.contact}</PublicLink>
            <PublicLink href="/pricing" className="inline-flex min-h-[44px] items-center gap-2 font-medium text-blue-600 hover:underline">
              {labels.askLink} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PublicLink>
          </div>
        </section>
      </div>
    </PublicShell>
  );
}
