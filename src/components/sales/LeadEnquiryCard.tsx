import { Card, CardTitle } from '@/components/ui/Card';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { isLocale, type Locale } from '@/i18n/config';
import { IN_APP_REQUEST_REFERRER, isSelfSignupRecord } from '@/lib/inquiryPlan';
import type { Dictionary } from '@/i18n/dictionaries';

export interface LeadEnquiry {
  id: string;
  contactName: string;
  message: string | null;
  /** The internship form's "roles you are hiring for". */
  openRoles?: string | null;
  marketplaces: string | null;
  referrer?: string | null;
  locale: string | null;
  createdAt: Date;
  handledAt?: Date | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  entryPath?: string | null;
}

// What the prospect wrote on the public form, on the lead it became (#4213).
// Read from the enquiry itself, never copied onto the record: one text, deleted
// when the enquiry is. Who may see it is the page's decision (the contact's own
// words follow the contact's e-mail and phone).
export function LeadEnquiryCard({ enquiries, locale, L, openRolesLabel }: { openRolesLabel?: string; enquiries: LeadEnquiry[]; locale: Locale; L: Dictionary['sales']['lead']['enquiry'] }) {
  if (enquiries.length === 0) return null;
  const cameFrom = (e: LeadEnquiry) =>
    [e.utmSource, e.utmMedium, e.utmCampaign].filter(Boolean).join(' / ') || (e.referrer === IN_APP_REQUEST_REFERRER ? null : e.referrer);
  const languages = new Intl.DisplayNames([locale], { type: 'language' });
  return (
    <Card padding="sm" className="mb-6" data-testid="sales-lead-enquiry">
      <CardTitle className="text-base">{L.title}</CardTitle>
      <ul className="mt-2 space-y-4">
        {enquiries.map((e) => (
          <li key={e.id} className="text-sm">
            <p className="text-xs text-gray-500">
              {fillTemplate(e.referrer === IN_APP_REQUEST_REFERRER ? L.fromApp : isSelfSignupRecord(e) ? L.fromSignup : L.from, { name: e.contactName, when: <RelativeTime date={e.createdAt} /> })}
            </p>
            {e.message && <p className="mt-1 whitespace-pre-wrap break-words text-gray-900 dark:text-gray-100">{e.message}</p>}
            {(e.marketplaces || e.openRoles || cameFrom(e) || e.entryPath || isLocale(e.locale)) && (
              <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                {e.openRoles && openRolesLabel && (
                  <div>
                    <dt className="text-xs text-gray-500">{openRolesLabel}</dt>
                    <dd className="whitespace-pre-wrap break-words text-gray-900 dark:text-gray-100">{e.openRoles}</dd>
                  </div>
                )}
                {e.marketplaces && (
                  <div>
                    <dt className="text-xs text-gray-500">{L.marketplaces}</dt>
                    <dd className="break-words text-gray-900 dark:text-gray-100">{e.marketplaces}</dd>
                  </div>
                )}
                {cameFrom(e) && (
                  <div>
                    <dt className="text-xs text-gray-500">{L.cameFrom}</dt>
                    <dd className="break-words text-gray-900 dark:text-gray-100" data-testid="sales-lead-enquiry-source">{cameFrom(e)}</dd>
                  </div>
                )}
                {e.entryPath && (
                  <div>
                    <dt className="text-xs text-gray-500">{L.entryPage}</dt>
                    <dd className="break-words text-gray-900 dark:text-gray-100" data-testid="sales-lead-enquiry-entry">{e.entryPath}</dd>
                  </div>
                )}
                {isLocale(e.locale) && (
                  <div>
                    <dt className="text-xs text-gray-500">{L.language}</dt>
                    <dd className="text-gray-900 dark:text-gray-100" data-testid="sales-lead-enquiry-language">{languages.of(e.locale)}</dd>
                  </div>
                )}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
