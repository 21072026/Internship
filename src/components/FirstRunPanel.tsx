import Link from 'next/link';
import { Upload, UserPlus, Users, Link2, CheckCircle } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { SampleProgram } from '@/components/admin/SampleProgram';
import { interpolate } from '@/lib/interpolate';
import type { InvitationProgress } from '@/lib/invitationProgress';
import type { Dictionary } from '@/i18n/dictionaries';

/**
 * The /admin first-run panel (#1751): a brand-new tenant sees three numbered
 * steps to its first pair instead of a dashboard of empty lists. The admin page
 * mounts it while the org has no relation at all; the first pairing (in a sales
 * organization: the first deal) makes it disappear.
 *
 * It READS nothing (how far the invitations got comes from the page): three links to screens that exist, the two shortcuts below
 * them (bring a list you already have; load the labelled sample programme —
 * only for whoever may, `sampleOrgId`), plus the Community terms when the org is on that plan (`community` is passed in,
 * resolved from the price list by the page). The tenant's data — stages,
 * templates — comes from the starter pack (#2066), never from here.
 */
export function FirstRunPanel({
  t,
  community,
  sampleOrgId,
  sales = false,
  invited = null,
}: {
  t: Dictionary['firstRun'];
  community: { activePairs: number | null; adminSeats: number | null } | null;
  sampleOrgId: string | null;
  /** A sales organization: the steps lead to the first deal; the copy is the MARKETING overlay's. */
  sales?: boolean;
  invited?: { mentors: InvitationProgress; mentees: InvitationProgress | null } | null;
}) {
  const steps: { icon: typeof Upload; title: string; body: string; href: string; people?: InvitationProgress | null }[] = sales ? [
    { icon: Upload, title: t.step1Title, body: t.step1Body, href: '/admin/import' },
    { icon: UserPlus, title: t.step2Title, body: t.step2Body, href: '/admin/companies?new=lead' },
    { icon: Users, title: t.step3Title, body: t.step3Body, href: '/admin/invite?role=MENTOR', people: invited?.mentors },
  ] : [
    { icon: UserPlus, title: t.step1Title, body: t.step1Body, href: '/admin/invite?role=MENTOR', people: invited?.mentors },
    { icon: Users, title: t.step2Title, body: t.step2Body, href: '/admin/invite?role=MENTEE', people: invited?.mentees },
    { icon: Link2, title: t.step3Title, body: t.step3Body, href: '/admin/mentorship' },
  ];
  return (
    <Card className="mb-8" data-testid="first-run-panel">
      <CardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.subtitle}</CardDescription>
      </CardHeader>
      <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {steps.map((step, i) => (
          <li key={step.href} className="flex flex-col rounded-xl border border-gray-200 dark:border-gray-700 p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white" aria-hidden="true">
                {i + 1}
              </span>
              <step.icon className="h-5 w-5 text-blue-600" aria-hidden="true" />
            </div>
            <h3 className="mt-3 font-semibold text-gray-900 dark:text-gray-100">{step.title}</h3>
            <p className="mt-1 flex-1 text-sm text-gray-600 dark:text-gray-400">{step.body}</p>
            {step.people && step.people.joined + step.people.waiting + step.people.expired > 0 && (
              <p className="mt-2 text-sm text-gray-700 dark:text-gray-300" data-testid={`first-run-progress-${i + 1}`}>
                {([['joined', t.invitesJoined], ['waiting', t.invitesWaiting], ['expired', t.invitesExpired]] as const)
                  .filter(([key]) => step.people![key] > 0)
                  .map(([key, text]) => interpolate(text, { n: step.people![key] }))
                  .join(' · ')}
                {step.people.waiting + step.people.expired > 0 && (
                  <>
                    {' '}
                    <Link href="/admin/invitations" className="font-medium text-blue-600 hover:underline">{t.invitesOpen}</Link>
                  </>
                )}
              </p>
            )}
            <Link href={step.href} data-testid={`first-run-step-${i + 1}`} className="mt-3 text-sm font-medium text-blue-600 hover:underline">
              {t.stepCta} →
            </Link>
          </li>
        ))}
      </ol>
      {!sales && <div className={`mt-6 grid gap-4 border-t border-gray-100 dark:border-gray-800 pt-4 ${sampleOrgId ? 'md:grid-cols-2' : ''}`}>
        <div data-testid="first-run-list">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t.listTitle}</h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t.listBody}</p>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <Link href="/admin/invite/bulk" className="font-medium text-blue-600 hover:underline">{t.listInvite} →</Link>
            <Link href="/admin/migrate" className="font-medium text-blue-600 hover:underline">{t.listMigrate} →</Link>
          </div>
        </div>
        {sampleOrgId && <SampleProgram t={t} orgId={sampleOrgId} loaded={false} />}
      </div>}
      {community && (
        <div className="mt-6 border-t border-gray-100 dark:border-gray-800 pt-4" data-testid="first-run-community">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t.communityTitle}</h3>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-400">
            {[
              community.activePairs != null ? t.communityPairs.replace('{pairs}', String(community.activePairs)) : null,
              community.adminSeats != null ? t.communityAdmins.replace('{admins}', String(community.adminSeats)) : null,
              t.communityFree,
            ]
              .filter((line): line is string => !!line)
              .map((line) => (
                <li key={line} className="flex items-center gap-1.5">
                  <CheckCircle className="h-4 w-4 text-green-600" aria-hidden="true" />
                  {line}
                </li>
              ))}
          </ul>
          <Link href="/pricing" className="mt-2 inline-block text-sm text-blue-600 hover:underline">{t.pricingLink}</Link>
        </div>
      )}
    </Card>
  );
}
