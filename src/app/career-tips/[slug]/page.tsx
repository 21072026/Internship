import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { CareerTipsNext } from '@/components/landing/CareerTipsNext';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { TIP_LABELS, TIP_TITLES, findTip, tipPath, tipsAfter } from '@/lib/careerTips';
import { pageMetadata } from '@/lib/pageMetadata';
import { TEMPLATE_LABELS, findTemplate, templatePath } from '@/lib/publicTemplates';
import { snippet } from '@/lib/snippet';

export const dynamic = 'force-dynamic';

// What an intern fills in, beside the tips about the internship itself.
const INTERN_TEMPLATES = ['internship-agreement-checklist', 'weekly-internship-report'].map((slug) => findTemplate(slug, 'internship')!);

type Params = { params: Promise<{ slug: string }> };

async function tipFor(params: Params['params']) {
  const { slug } = await params;
  return (await resolveRequestVertical()) === 'MARKETING' ? null : findTip(slug);
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const tip = await tipFor(params);
  if (!tip) return {};
  const { locale } = await getServerDictionary();
  return pageMetadata(
    () => ({ title: TIP_TITLES[tip.key][locale], description: snippet(tip.content[locale].intro) ?? '' }),
    `${tipPath(tip.key)}/opengraph-image`,
  );
}

export default async function CareerTipPage({ params }: Params) {
  const tip = await tipFor(params);
  if (!tip) notFound();
  const { locale, t } = await getServerDictionary();
  const labels = TIP_LABELS[locale];
  const copy = tip.content[locale];
  const link = 'inline-flex min-h-[44px] items-center font-medium text-blue-600 hover:underline';

  return (
    <PublicShell breadcrumb={{ name: TIP_TITLES[tip.key][locale], path: tipPath(tip.key), parent: { name: labels.nav, path: '/career-tips' } }}>
      <article className="mx-auto max-w-2xl px-4 py-16 sm:py-20" data-testid="career-tip">
        <p className="text-sm font-medium text-gray-600">{labels.topics[tip.topic]}</p>
        <h1 className="mt-2 text-4xl font-bold leading-tight tracking-tight text-gray-900">{copy.subject}</h1>
        <p className="mt-5 text-lg leading-relaxed text-gray-700">{copy.intro}</p>
        <ol className="mt-10 space-y-8">
          {copy.tips.map((item) => (
            <li key={item.title} className="flex gap-4">
              <span className="text-2xl leading-8" aria-hidden="true">{item.emoji}</span>
              <div>
                <h2 className="text-xl font-semibold leading-8 text-gray-900">{item.title}</h2>
                <p className="mt-1 leading-relaxed text-gray-700">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
        {copy.action && (
          <section className="mt-10 rounded-2xl border border-blue-200 bg-blue-50 p-6">
            <h2 className="font-semibold text-gray-900">{labels.action}</h2>
            <p className="mt-1 leading-relaxed text-gray-800">{copy.action}</p>
          </section>
        )}
        {copy.mentorNote && (
          <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-6">
            <h2 className="font-semibold text-gray-900">{labels.mentor}</h2>
            <p className="mt-1 leading-relaxed text-gray-700">{copy.mentorNote}</p>
          </section>
        )}
        <nav aria-label={labels.next} className="mt-12">
          <h2 className="font-semibold text-gray-900">{labels.next}</h2>
          <ul className="mt-2">
            {tipsAfter(tip).map((other) => (
              <li key={other.key}><PublicLink href={tipPath(other.key)} className={link}>{other.content[locale].subject}</PublicLink></li>
            ))}
            <li><PublicLink href="/career-tips" className={link}>{labels.all}</PublicLink></li>
          </ul>
        </nav>
        {tip.topic === 'internship' && (
          <nav aria-label={TEMPLATE_LABELS[locale].column} className="mt-8" data-testid="career-tip-templates">
            <h2 className="font-semibold text-gray-900">{TEMPLATE_LABELS[locale].column}</h2>
            <ul className="mt-2">
              {INTERN_TEMPLATES.map((template) => (
                <li key={template.slug}><PublicLink href={templatePath(template.slug)} className={link}>{template.copy[locale].nav}</PublicLink></li>
              ))}
            </ul>
          </nav>
        )}
        <CareerTipsNext locale={locale} createAccount={t.auth.createAccount} />
      </article>
    </PublicShell>
  );
}
