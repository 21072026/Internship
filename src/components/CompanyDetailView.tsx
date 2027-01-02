import { RecordTitle } from '@/components/RecordTitle';
import { interpolate } from '@/lib/interpolate';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { RecordPager } from '@/components/ui/RecordPager';
import { redactCompanyForReader, redactContactForReader } from '@/lib/companyVisibility';
import { stageLabel, type ResolvedStage } from '@/lib/pipelineStages';
import { isOpenDeal, openValueText } from '@/lib/openDealValue';
import { formatMinorAmount } from '@/lib/money';
import { isCloseDatePassed } from '@/lib/dealForecast';
import { formatDate } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import type { CompanyDetailData } from '@/lib/companyDetail';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { InteractionTypeBadge } from '@/components/InteractionTypeBadge';
import { CompanyExternalIdForm } from '@/components/admin/CompanyExternalIdForm';
import { AccountOwnerForm } from '@/components/sales/AccountOwnerForm';
import { AccountNotesCard } from '@/components/sales/AccountNotesCard';
import type { AccountNoteView } from '@/lib/accountNotes';
import { ContactPermissionEditor } from '@/components/admin/ContactPermissionEditor';
import { CompanyContactsEditor } from '@/components/admin/CompanyContactsEditor';
import { CompanyChannelsEditor } from '@/components/admin/CompanyChannelsEditor';
import { channelLabel } from '@/lib/salesChannels';
import { PRIMARY_CONTACT_ID, hasPrimary, primaryAsContact } from '@/lib/companyContactsRule';
import { ownerObjected } from '@/lib/contactPermissionRule';
import { CONTACT_CHANNELS, marketingEmailAllowed } from '@/lib/contactPermissionRule';
import { UsageSparkline } from '@/components/UsageSparkline';
import { telHref } from '@/lib/telHref';
import { contentLang } from '@/lib/contentLanguage';

// The account detail screen (#2560), rendered by the ADMIN page and — without
// any of its editors — by the sales rep's own view (/sales/accounts/[id], #2580).
// What the rows ARE is decided by the loader (src/lib/companyDetail.ts); this
// file only draws them. The column rule stays in src/lib/companyVisibility.ts:
// a non-ADMIN reader never gets the ADMIN-only fields, whoever renders this.

/** What names a record's page: the funnel rows and the interactions both carry it. */
type RecordRef = { id: string; mentee: { id: string } };

function Field({ label, value, testId }: { label: string; value?: ReactNode; testId?: string }) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <div data-testid={testId}>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-900 dark:text-gray-100 break-words">{value}</dd>
    </div>
  );
}

type ListedContact = {
  id: string;
  isPrimary: boolean;
  name?: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
};

/** The read-only list a non-editor sees — already redacted by the caller. */
function ContactList({ contacts, labels }: { contacts: ListedContact[]; labels: Dictionary['companyDetail']['contacts'] }) {
  if (contacts.length === 0) return <p className="text-sm text-gray-500">{labels.none}</p>;
  return (
    <ul className="divide-y divide-gray-100 dark:divide-gray-800" data-testid="company-contacts-list">
      {contacts.map((c) => (
        <li key={c.id} className="py-2 text-sm" data-testid={`company-contact-${c.id}`}>
          <span className="font-medium text-gray-900 dark:text-gray-100">{c.name ?? c.email}</span>
          {c.isPrimary && (
            <Badge variant="info" className="ml-2">
              {labels.primary}
            </Badge>
          )}
          {c.position && <span className="ml-2 text-gray-500">{c.position}</span>}
          <div className="text-gray-600 dark:text-gray-400">
            {[c.email, c.phone].filter(Boolean).join(' · ')}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CompanyDetailView({
  data,
  actions,
  role,
  t,
  locale,
  stages,
  backHref,
  backLabel,
  personHref,
  rolesHref,
  showAdminEditors,
  accountOwner,
  accountNotes,
  enquiry,
  todos,
  tags,
  contactsEditable = false,
}: {
  data: CompanyDetailData;
  /** What the reader can do with the company, beside its name. */
  actions?: React.ReactNode;
  role: string;
  t: Dictionary;
  locale: Locale;
  stages: ResolvedStage[];
  backHref: string;
  backLabel: string;
  personHref: (relation: RecordRef) => string;
  /** Where the reader works with open roles; with no id, all of this company's. */
  rolesHref?: (roleId?: string) => string;
  /** The external-id editor writes through an ADMIN-only route. */
  showAdminEditors: boolean;
  /**
   * Who looks after the account (#4162). Absent where the product has no sales
   * surface; `candidates` only for a viewer the owner route accepts.
   */
  accountOwner?: { candidates: { id: string; fullName: string }[] | null };
  /** What happened with the account itself (#4162); null for a viewer who may not read it. */
  accountNotes?: { canWrite: boolean; notes: AccountNoteView[] } | null;
  /** What they wrote on the public form (admin page). */
  enquiry?: ReactNode;
  /** What is to be done about it, above what was said: the administration's page only. */
  todos?: ReactNode;
  /** The organisation's labels on it, under its name: the administration's page only. */
  tags?: ReactNode;
  /** The viewer may add and edit contacts here (contactEditor(), #4273), so they read them in full. */
  contactsEditable?: boolean;
}) {
  const d = t.companyDetail;
  const { contactName, contactPhone, contactPosition } = data.company;
  const company = {
    ...redactCompanyForReader(data.company, role),
    ...(contactsEditable ? { contactName, contactPhone, contactPosition } : {}),
  } as typeof data.company;
  const { interactions } = data;
  const date = (value: Date) => formatDate(value, locale);
  const p = d.permission;
  const permissionFor = (channel: string) => company.contactPermissions.find((row) => row.channel === channel) ?? null;
  // The same gate a marketing send asks (src/lib/contactPermissionRule.ts),
  // against the address on file NOW: a confirmation is for the address that
  // confirmed, not for whoever the contact is today.
  const emailPermitted = company.contactEmail
    ? marketingEmailAllowed(permissionFor('EMAIL'), company.contactEmail)
    : false;

  // The list behind the contact card, and the open positions: an editor always
  // needs them; a reader only when they say something the page has not (#4183).
  const showContacts = showAdminEditors || contactsEditable || data.company.contacts.length > 0;
  const showNeeds = (showAdminEditors && !!rolesHref) || company.requisitions.length > 0;
  // Only a sales product estimates deals (#4273): without an estimate, no column.
  const showValues = company.mentorships.some((r) => r.value);
  const openValue = openValueText([...company.mentorships, ...data.olderDeals], stages, locale);
  const now = new Date();
  const linkClass = 'text-blue-600 hover:underline dark:text-blue-400';

  return (
    <div data-testid="company-detail">
      <RecordPager list={backHref} id={company.id} label={backLabel} />

      <div className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <RecordTitle name={company.name} />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100" data-testid="company-detail-name">
            {company.name}
          </h1>
          {company.industry && <p className="mt-1 text-gray-500">{company.industry}</p>}
          {tags && <div className="mt-3">{tags}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {company.externalId && (
            <Badge variant="default" data-testid="company-detail-external-id">
              <span className="font-mono">{company.externalId}</span>
            </Badge>
          )}
          {actions}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{d.sections.account}</CardTitle>
          </CardHeader>
          <dl className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {accountOwner && (
              <Field label={d.owner.label} value={data.accountOwner ? (data.accountOwner.isActive ? data.accountOwner.fullName : interpolate(d.owner.gone, { name: data.accountOwner.fullName })) : d.owner.none} testId="company-detail-owner" />
            )}
            <Field label={d.fields.industry} value={company.industry} />
            <Field label={d.fields.size} value={company.size} />
            <Field label={d.fields.country} value={company.country} />
            <Field label={d.fields.address} value={company.address} />
            <Field label={d.fields.vatId} value={company.vatId} testId="company-detail-vat-id" />
            <Field label={d.fields.quota} value={company.quota} />
            <Field label={d.fields.createdAt} value={<RelativeTime date={company.createdAt} />} />
          </dl>
          {company.description && (
            <div className="mb-6" data-testid="company-detail-description">
              <p className="text-xs text-gray-500">{d.fields.description}</p>
              <p className="whitespace-pre-line text-sm text-gray-600">{company.description}</p>
            </div>
          )}
          {accountOwner?.candidates && (
            <AccountOwnerForm
              companyId={company.id}
              current={data.accountOwner}
              candidates={accountOwner.candidates}
              labels={d.owner}
            />
          )}
          {showAdminEditors && (
            <CompanyExternalIdForm companyId={company.id} initial={company.externalId} labels={d.externalId} />
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{d.sections.contact}</CardTitle>
          </CardHeader>
          <dl className="grid grid-cols-1 gap-4" data-testid="company-detail-contact">
            <Field label={d.fields.contactName} value={company.contactName} testId="company-detail-contact-name" />
            <Field label={d.fields.contactEmail} value={
              company.contactEmail && (
                <>
                  <a href={`mailto:${company.contactEmail}`} className={linkClass}>{company.contactEmail}</a>
                  <p
                    data-testid="company-detail-email-permission"
                    data-permitted={emailPermitted ? 'true' : 'false'}
                    className={
                      emailPermitted
                        ? 'mt-4 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800'
                        : 'mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800'
                    }
                  >
                    {emailPermitted ? p.emailAllowed : p.emailWarning}
                  </p>
                </>
              )
            } />
            <Field label={d.fields.contactPhone} testId="company-detail-contact-phone" value={
              company.contactPhone && telHref(company.contactPhone) ? (
                <a href={telHref(company.contactPhone)} className={linkClass}>{company.contactPhone}</a>
              ) : (
                company.contactPhone
              )
            } />
          </dl>
          {!company.contactName && !company.contactEmail && !company.contactPhone && (
            <p className="text-sm text-gray-500">{d.notSet}</p>
          )}
        </Card>
      </div>

      {/* What the page is opened for comes before the paperwork (#4183). */}
      {enquiry}

      <Card className="mb-6">
        <CardHeader>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitle>{d.sections.funnel}</CardTitle>
            {openValue && (
              <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="company-detail-open-value">
                {t.sales.accounts.openValue}: <span className="font-semibold">{openValue}</span>
              </p>
            )}
          </div>
        </CardHeader>
        {company.mentorships.length === 0 ? (
          <p className="text-sm text-gray-500">{d.funnel.empty}</p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} aria-label={d.sections.funnel} role="region">
            <table className="w-full text-left text-sm" data-testid="company-detail-relations">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-4 font-medium">{d.funnel.person}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{d.funnel.stage}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{d.funnel.owner}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{d.funnel.status}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{d.funnel.trial}</th>
                  {showValues && <th scope="col" className="py-2 pr-4 font-medium">{t.dealValue.title}</th>}
                  <th scope="col" className="py-2 font-medium">{d.funnel.nextAction}</th>
                </tr>
              </thead>
              <tbody>
                {company.mentorships.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-gray-100 align-top last:border-0"
                    data-testid={`company-detail-relation-${r.id}`}
                  >
                    <td className="py-2 pr-4">
                      <Link href={personHref(r)} className="font-medium text-blue-600 hover:underline">
                        {r.mentee.fullName}
                      </Link>
                      {r.earlierMentors.length > 0 && (
                        <p className="mt-0.5 text-xs text-gray-500" data-testid={`company-detail-relation-chain-${r.id}`}>
                          {d.funnel.continues.replace('{name}', r.earlierMentors.join(', '))}
                        </p>
                      )}
                      {r.wonBack && (
                        <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300" data-testid={`company-detail-relation-won-back-${r.id}`}>
                          {d.funnel.wonBack}
                        </p>
                      )}
                    </td>
                    <td className="py-2 pr-4" data-testid={`company-detail-relation-stage-${r.id}`}>
                      {stageLabel(stages, r.pipelineStatus, locale)}
                    </td>
                    <td className="py-2 pr-4">{r.mentor.fullName}</td>
                    <td className="py-2 pr-4">
                      <Badge variant={r.status === 'ACTIVE' ? 'success' : 'default'}>
                        {r.status === 'ACTIVE' ? d.funnel.statusActive : d.funnel.statusCompleted}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {r.trialStartedAt && r.trialEndsAt
                        ? d.funnel.trialWindow
                            .replace('{start}', date(r.trialStartedAt))
                            .replace('{end}', date(r.trialEndsAt))
                        : r.trialEndsAt
                          ? d.funnel.trialEnds.replace('{date}', date(r.trialEndsAt))
                          : d.notSet}
                    </td>
                    {showValues && (
                      <td className="py-2 pr-4 whitespace-nowrap" data-testid={`company-detail-relation-value-${r.id}`}>
                        {r.value ? formatMinorAmount(r.value.valueMinor, r.value.currency, locale) : d.notSet}
                        {r.value?.expectedCloseOn && (
                          <p
                            className={
                              isOpenDeal(r, stages) && isCloseDatePassed(r.value.expectedCloseOn, now)
                                ? 'text-xs text-red-700 dark:text-red-400'
                                : 'text-xs text-gray-600 dark:text-gray-400'
                            }
                          >
                            {t.dealValue.closesOn.replace('{date}', formatDate(r.value.expectedCloseOn, locale, { timeZone: 'UTC' }))}
                          </p>
                        )}
                      </td>
                    )}
                    <td className="py-2" data-testid={`company-detail-relation-next-${r.id}`}>
                      {r.nextActionAt || r.nextActionNote ? (
                        <>
                          {r.nextActionAt && <span className="whitespace-nowrap">{date(r.nextActionAt)}</span>}
                          {r.nextActionNote && <p className="text-xs text-gray-600">{r.nextActionNote}</p>}
                        </>
                      ) : (
                        d.notSet
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.olderDeals.length > 0 && (
              <p className="mt-3 text-sm text-gray-600 dark:text-gray-400" data-testid="company-detail-relations-capped">
                {interpolate(t.common.listNewestOf, { shown: String(company.mentorships.length), total: String(company.mentorships.length + data.olderDeals.length) })}
              </p>
            )}
          </div>
        )}
      </Card>

      {todos}
      {accountNotes && <AccountNotesCard companyId={company.id} {...accountNotes} labels={d.accountNotes} />}

      <div className={`mb-6 grid grid-cols-1 items-start gap-6 ${showNeeds ? 'lg:grid-cols-2' : ''}`}>
        <Card>
          <CardHeader>
            <CardTitle>{d.sections.interactions}</CardTitle>
          </CardHeader>
          {interactions.length === 0 ? (
            <p className="text-sm text-gray-500">{d.interactionsEmpty}</p>
          ) : (
            <ul className="space-y-3" data-testid="company-detail-interactions">
              {interactions.map((i) => (
                <li key={i.id} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <InteractionTypeBadge type={i.type} />
                    <span className="text-gray-500">{date(i.date)}</span>
                    <Link href={personHref(i.relation)} className={`min-w-0 ${linkClass}`} data-testid={`company-detail-interaction-lead-${i.id}`}>
                      {d.interactionWith.replace('{name}', i.relation.mentee.fullName)}
                    </Link>
                  </div>
                  {i.subject && <p className="mt-1 font-medium text-gray-900 dark:text-gray-100">{i.subject}</p>}
                  <p lang={contentLang(i.notes)} className="mt-0.5 line-clamp-2 text-gray-600">{i.notes}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {showNeeds && (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <CardTitle>{d.sections.needs}</CardTitle>
                {rolesHref && <Link href={rolesHref()} className={`text-sm ${linkClass}`} data-testid="company-detail-all-roles">{d.allRoles}</Link>}
              </div>
            </CardHeader>
            {/* Open positions are Requisitions only (#1875). */}
            {company.requisitions.length === 0 ? (
              <p className="text-sm text-gray-500">{d.needsEmpty}</p>
            ) : (
              <ul className="space-y-1.5">
                {company.requisitions.map((req) => (
                  <li
                    key={req.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs"
                  >
                    {rolesHref ? (
                      <Link href={rolesHref(req.id)} className="min-w-0 font-medium text-blue-600 hover:underline">{req.title}</Link>
                    ) : (
                      <span className="min-w-0 font-medium text-gray-700">{req.title}</span>
                    )}
                    <span className="text-gray-500">
                      {req.filled}/{req.openings}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      {/* The address book (#2442, docs/company-contacts.md): the primary contact
          first — it IS the account's contact columns — then everyone else. */}
      {showContacts && (
        <Card className="mb-6" data-testid="company-detail-contacts">
          <CardHeader>
            <CardTitle>{d.contacts.title}</CardTitle>
          </CardHeader>
          {showAdminEditors || contactsEditable ? (
            <CompanyContactsEditor
              canManage={showAdminEditors}
              companyId={company.id}
              contacts={[
                ...(hasPrimary(data.company)
                  ? [{ id: PRIMARY_CONTACT_ID, isPrimary: true, ...primaryAsContact(data.company) }]
                  : []),
                ...data.company.contacts.map((c) => ({ ...c, isPrimary: false })),
              ]}
              labels={d.contacts}
            />
          ) : (
            <ContactList
              contacts={[
                ...(hasPrimary(data.company)
                  ? [{ id: PRIMARY_CONTACT_ID, isPrimary: true, ...primaryAsContact(data.company) }]
                  : []),
                ...data.company.contacts.map((c) => ({ ...c, isPrimary: false })),
              ].map((c) => redactContactForReader(c, role))}
              labels={d.contacts}
            />
          )}
        </Card>
      )}

      {/* Sales channels (#2408): where this merchant sells and ships. A product without a
          sales surface asks nobody that; what an import wrote there still shows. */}
      {(accountOwner || data.company.channels.length > 0) && <Card className="mb-6" data-testid="company-detail-channels">
        <CardHeader>
          <CardTitle>{d.channels.title}</CardTitle>
        </CardHeader>
        {showAdminEditors ? (
          <CompanyChannelsEditor companyId={company.id} channels={data.company.channels} labels={d.channels} />
        ) : data.company.channels.length === 0 ? (
          <p className="text-sm text-gray-500">{d.channels.none}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {data.company.channels.map((c) => (
              <li key={c.channel}>
                <Badge variant={c.status === 'USING' ? 'success' : c.status === 'INTERESTED' ? 'info' : 'default'}>
                  {channelLabel(c.channel)} · {d.channels.statuses[c.status as keyof typeof d.channels.statuses] ?? c.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>}

      {/* Contact permission and its evidence (#2577, docs/contact-permission.md). */}
      <Card className="mb-6" data-testid="company-detail-permission">
        <CardHeader>
          <CardTitle>{p.title}</CardTitle>
        </CardHeader>
        <p className="mb-4 text-sm text-gray-500">{p.intro}</p>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {CONTACT_CHANNELS.map((channel) => {
            const row = permissionFor(channel);
            return (
              <div key={channel} data-testid={`company-detail-permission-${channel}`}>
                <dt className="text-xs text-gray-500">{p.channels[channel]}</dt>
                <dd className="text-sm text-gray-900 dark:text-gray-100">
                  {!row ? (
                    <span className="text-gray-500">{p.notRecorded}</span>
                  ) : (
                    <>
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={row.revokedAt ? 'danger' : row.basis === 'NONE' || row.basis === 'INQUIRY_REPLY' ? 'default' : 'success'}
                          data-testid={`company-detail-permission-basis-${channel}`}
                          data-basis={row.basis}
                          data-revoked={row.revokedAt ? 'true' : 'false'}
                        >
                          {p.bases[row.basis]}
                        </Badge>
                        {row.revokedAt && (
                          <span className="text-xs text-red-700">{p.revoked.replace('{date}', date(row.revokedAt))}</span>
                        )}
                        {row.revokedAt && ownerObjected(row) && (
                          <Badge variant="danger" data-testid={`company-detail-permission-objection-${channel}`}>
                            {p.objection}
                          </Badge>
                        )}
                      </span>
                      <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
                        {row.address && <li>{p.address.replace('{address}', row.address)}</li>}
                        {row.requestedAt && <li>{p.requested.replace('{date}', date(row.requestedAt))}</li>}
                        {row.confirmedAt && <li>{p.confirmed.replace('{date}', date(row.confirmedAt))}</li>}
                        {row.textVersion && (
                          <li>{p.textVersion.replace('{version}', row.textVersion).replace('{locale}', row.textLocale ?? '—')}</li>
                        )}
                        <li>{p.source.replace('{source}', p.sources[row.source])}</li>
                        {role === 'ADMIN' && row.reason && <li>{p.reason.replace('{reason}', row.reason)}</li>}
                      </ul>
                    </>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        {showAdminEditors && (
          <ContactPermissionEditor
            companyId={company.id}
            labels={{ ...p.editor, channels: p.channels, bases: p.bases }}
            lockedChannels={CONTACT_CHANNELS.filter((channel) => {
              const row = permissionFor(channel);
              return !!row && !!row.revokedAt && ownerObjected(row);
            })}
          />
        )}
      </Card>

      {/* Product usage (#2448) — only once the feed has delivered something
          for this account in the window; the attention queue's footnote is
          what says a feed is missing altogether. */}
      {data.usage.some((pt) => pt.value !== null) && (
        <Card className="mb-6" data-testid="company-usage-card">
          <CardHeader>
            <CardTitle>{d.usage.title}</CardTitle>
          </CardHeader>
          <UsageSparkline series={data.usage} labels={d.usage} />
        </Card>
      )}

      {/* What a pull connector knows about the account (docs/integrations/klaviyo.md):
          the provider's own data, shown as information. Its consent is never
          this CRM's contact permission — that card is above. */}
      {data.externalProfiles.map((info, i) => (
        <Card className="mb-6" data-testid="company-klaviyo-card" key={`${info.provider}-${i}`}>
          <CardHeader>
            <CardTitle>{d.klaviyo.title}</CardTitle>
          </CardHeader>
          <p className="mb-4 text-xs text-gray-500">{d.klaviyo.note}</p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={d.klaviyo.source} value={info.source} testId="company-klaviyo-source" />
            <Field label={d.klaviyo.emailConsent} value={info.emailConsent} testId="company-klaviyo-consent" />
            <Field label={d.klaviyo.smsConsent} value={info.smsConsent} />
            <Field label={d.klaviyo.jobTitle} value={info.jobTitle} />
            <Field label={d.klaviyo.location} value={info.location} testId="company-klaviyo-location" />
            <Field label={d.klaviyo.updated} value={info.updatedAt ? <RelativeTime date={info.updatedAt} /> : null} />
          </dl>
          {info.properties.length > 0 && (
            <div className="mt-4" data-testid="company-klaviyo-properties">
              <p className="text-xs text-gray-500">{d.klaviyo.properties}</p>
              <dl className="mt-1 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                {info.properties.map(([k, v]) => (
                  <div key={k} className="flex gap-2 break-all">
                    <dt className="font-medium text-gray-700 dark:text-gray-300">{k}</dt>
                    <dd className="text-gray-600 dark:text-gray-400">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
