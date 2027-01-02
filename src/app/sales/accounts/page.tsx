import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { Building2, SearchX } from 'lucide-react';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { myAccountsWhere } from '@/lib/accountOwner';
import { getServerDictionary } from '@/i18n/server';
import { searchWhere } from '@/lib/searchText';
import type { Prisma } from '@prisma/client';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { getLastContacts } from '@/lib/lastContact';
import { openValueText } from '@/lib/openDealValue';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SalesLeadSearchField } from '@/components/sales/SalesLeadSearchField';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { marketingEmailPermissionFilter } from '@/lib/contactPermission';
import { marketingEmailAllowed } from '@/lib/contactPermissionRule';
import { NewSalesLeadButton } from '@/components/sales/NewSalesLeadButton';
import { salesLeadCreateAvailable } from '@/lib/salesLeadCreate';
import { signInHere } from '@/lib/signInHere';

// The rep's own accounts (#2580, #4162): the ones they look after, plus the
// companies behind at least one of THEIR relations, in their tenant
// (`myAccountsWhere`, src/lib/accountOwner.ts). The count next to each is
// the rep's own records there, never the account's total (the same rule
// docs/role-access-matrix.md sets for `_count.mentorships` on the list route).

// Searched by name, contact name, e-mail or phone, and paged (#4273); the open
// value and the last contact are read from those same own records.

const PAGE_SIZE = 50;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

const EMAIL_PERMISSION = {
  where: { channel: 'EMAIL' },
  select: { channel: true, basis: true, revokedAt: true, confirmedAt: true, address: true },
} as const;

export default async function SalesAccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // "With provable e-mail permission" (#2577) — the same filter as
  // /admin/companies, from the one rule. Any other value is no filter.
  const params = await searchParams;
  const onlyPermitted = one(params.permission) === 'email';
  const q = one(params.q).trim().slice(0, 100);
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  const capabilities = await shellCapabilities(session.user.orgId);
  // The second door, like the detail pages: Next renders a layout and its page
  // in parallel, so the layout's redirect is not what stops these queries.
  if (!hasSalesSurface(session.user.role, capabilities) || !capabilities.includes('companies')) notFound();

  const tenant = await tenantWhere(session);
  const own = withinTenant({ mentorId: session.user.id }, tenant);
  const mine = myAccountsWhere(session.user.id, tenant);
  const and: Prisma.CompanyWhereInput[] = [mine];
  // An account the admin archived leaves the list, unless the rep still has an
  // open deal there. A search finds it, marked, so nobody types it in again.
  if (!q) and.push({ OR: [{ archivedAt: null }, { mentorships: { some: withinTenant({ mentorId: session.user.id, status: 'ACTIVE' as const }, tenant) } }] });
  if (q) {
    and.push(
      searchWhere<Prisma.CompanyWhereInput>(q, (text) => [
        { name: text },
        // Every row is an account whose contacts the viewer may read in full
        // (contactEditor(), src/lib/companyContactsAccess.ts): a match tells nothing new.
        { contactName: text },
        { contactEmail: text },
        { contactPhone: text },
        { contacts: { some: { OR: [{ name: text }, { email: text }, { phone: text }] } } },
      ]),
    );
  }
  // The query filter checks the stored permission row; it cannot check that the
  // row's address is still the contact e-mail (Prisma does not compare two
  // columns). This view is labelled "accounts you may e-mail", so it keeps only
  // what the badge and the send gate would also say yes to — one rule, not two.
  // Decided before paging, so the count and the pages are of what is shown.
  if (onlyPermitted) {
    const candidates = await prisma.company.findMany({
      where: withinTenant({ AND: [...and, marketingEmailPermissionFilter()] }, tenant),
      select: { id: true, contactEmail: true, contactPermissions: EMAIL_PERMISSION },
    });
    const allowed = candidates.filter((c) => !!c.contactEmail && marketingEmailAllowed(c.contactPermissions[0], c.contactEmail));
    and.push({ id: { in: allowed.map((c) => c.id) } });
  }
  const total = await prisma.company.count({ where: withinTenant({ AND: and }, tenant) });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number.parseInt(one(params.page), 10) || 1), pages);
  const companies = await prisma.company.findMany({
    where: withinTenant({ AND: and }, tenant),
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      name: true,
      industry: true,
      archivedAt: true,
      contactEmail: true,
      accountOwner: { select: { id: true, orgId: true, fullName: true } },
      contactPermissions: EMAIL_PERMISSION,
      mentorships: {
        where: own,
        select: { id: true, mentorId: true, menteeId: true, status: true, pipelineStatus: true, value: { select: { valueMinor: true, currency: true } } },
      },
    },
  });

  const { t, locale } = await getServerDictionary();
  const [stages, lastContacts] = await Promise.all([
    resolvePipelineStages(session.user.orgId, locale),
    getLastContacts(companies.flatMap((c) => c.mentorships)),
  ]);
  type Records = (typeof companies)[number]['mentorships'];
  const lastContact = (records: Records) =>
    records.reduce<Date | null>((latest, r) => {
      const at = lastContacts.get(r.id)?.at ?? null;
      return at && (!latest || at > latest) ? at : latest;
    }, null);
  const href = (change: { q?: string; permission?: boolean; page?: number }) => {
    const next = { q, permission: onlyPermitted, page: 1, ...change };
    const p = new URLSearchParams();
    if (next.permission) p.set('permission', 'email');
    if (next.q) p.set('q', next.q);
    if (next.page > 1) p.set('page', String(next.page));
    return p.size ? `/sales/accounts?${p}` : '/sales/accounts';
  };
  const s = t.sales.accounts;
  // Another tenant's person (a bad import) is shown as nobody.
  const ownerName = (o: { id: string; orgId: string | null; fullName: string } | null) =>
    !o || o.orgId !== (session.user.orgId ?? null) ? null : o.id === session.user.id ? s.ownerMe : o.fullName;
  const canCreateLead = await salesLeadCreateAvailable(session.user.orgId, capabilities);

  return (
    <div data-testid="sales-accounts">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.title}</h1>
          <p className="text-gray-500 mt-1">{s.subtitle}</p>
        </div>
        {canCreateLead && <NewSalesLeadButton />}
      </div>
      <nav className="mb-4 flex gap-2 text-sm" aria-label={s.permission} data-testid="sales-accounts-permission-filter">
        <Link
          href={href({ permission: false })}
          aria-current={onlyPermitted ? undefined : 'page'}
          className={`rounded-full px-3 py-1 ${onlyPermitted ? 'bg-gray-100 text-gray-700' : 'bg-gray-900 text-white'}`}
        >
          {s.permissionAll}
        </Link>
        <Link
          href={href({ permission: true })}
          aria-current={onlyPermitted ? 'page' : undefined}
          data-testid="sales-accounts-permission-email"
          className={`rounded-full px-3 py-1 ${onlyPermitted ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'}`}
        >
          {s.permissionEmail}
        </Link>
      </nav>
      {/* A plain GET form, like the lead list's: the search lives in the URL. */}
      <form action="/sales/accounts" method="get" role="search" className="mb-4 flex flex-wrap items-center gap-2" key={href({})}>
        {onlyPermitted && <input type="hidden" name="permission" value="email" />}
        <SalesLeadSearchField defaultValue={q} label={s.search} total={total} filtered={!!q} testId="sales-accounts-search" />
        <button type="submit" className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">
          {t.sales.leads.apply}
        </button>
        {q && (
          <Link href={href({ q: '' })} data-testid="sales-accounts-clear" className="text-sm text-blue-600 hover:underline">
            {t.sales.leads.clear}
          </Link>
        )}
      </form>
      <Card>
        {companies.length > 0 && <p className="mb-3 text-sm text-gray-500" data-testid="sales-accounts-count">{s.count.replace('{n}', String(total))}</p>}
        {companies.length === 0 ? (
          <div data-testid="sales-accounts-empty">
            {q || onlyPermitted ? (
              <EmptyState testId="no-matches" size="sm" icon={SearchX} title={s.noMatch} action={{ label: t.sales.leads.clear, href: '/sales/accounts' }} />
            ) : (
              // A new lead brings its company along, so it is the way to a first account.
              <EmptyState
                testId="sales-accounts"
                icon={Building2}
                title={s.emptyTitle}
                body={s.empty}
                action={canCreateLead ? { label: t.sales.newLead.button, href: '/sales/accounts?new=lead' } : undefined}
              />
            )}
          </div>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} aria-label={s.title} role="region">
            <table className="w-full text-left text-sm" data-testid="sales-accounts-table">
              <thead>
                <tr className="border-b border-gray-200 text-xs text-gray-500">
                  <th scope="col" className="py-2 pr-4 font-medium">{s.name}</th>
                  {/* A phone shows the industry under the name, or the last column is cut off. */}
                  <th scope="col" className="hidden py-2 pr-4 font-medium sm:table-cell">{s.industry}</th>
                  <th scope="col" className="hidden py-2 pr-4 font-medium sm:table-cell">{s.owner}</th>
                  <th scope="col" className="py-2 pr-4 font-medium">{s.records}</th>
                  <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">{s.openValue}</th>
                  <th scope="col" className="hidden py-2 pr-4 font-medium lg:table-cell">{t.sales.leads.columns.lastContact}</th>
                  <th scope="col" className="py-2 font-medium">{s.permission}</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((c) => {
                  const contacted = lastContact(c.mentorships);
                  return (
                  <tr key={c.id} className="border-b border-gray-100 last:border-0" data-testid={`sales-account-${c.id}`}>
                    <td className="py-2 pr-4">
                      <Link href={`/sales/accounts/${c.id}`} className="font-medium text-blue-600 hover:underline">
                        {c.name}
                      </Link>
                      {c.archivedAt && <Badge className="ml-2">{t.companiesPage.archiving.archive}</Badge>}
                      {c.industry && <span className="block text-xs text-gray-500 sm:hidden">{c.industry}</span>}
                    </td>
                    <td className="hidden py-2 pr-4 text-gray-600 sm:table-cell">{c.industry ?? '—'}</td>
                    <td className="hidden py-2 pr-4 text-gray-600 sm:table-cell" data-testid={`sales-account-owner-${c.id}`}>
                      {ownerName(c.accountOwner) ?? '—'}
                    </td>
                    <td className="py-2 pr-4 text-gray-600">{c.mentorships.length}</td>
                    <td className="hidden whitespace-nowrap py-2 pr-4 text-gray-600 md:table-cell" data-testid={`sales-account-value-${c.id}`}>
                      {openValueText(c.mentorships, stages, locale) || '—'}
                    </td>
                    <td className="hidden whitespace-nowrap py-2 pr-4 text-gray-600 lg:table-cell" data-testid={`sales-account-contact-${c.id}`}>
                      {contacted ? <RelativeTime date={contacted} /> : '—'}
                    </td>
                    <td className="py-2 text-gray-600" data-testid={`sales-account-permission-${c.id}`}>
                      {c.contactEmail && marketingEmailAllowed(c.contactPermissions[0], c.contactEmail) ? s.permissionYes : '—'}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav aria-label={s.paging} className="mt-4 flex items-center justify-between text-sm" data-testid="sales-accounts-paging">
            {page > 1 ? <Link rel="prev" href={href({ page: page - 1 })} className="text-blue-600 hover:underline">{t.sales.leads.previous}</Link> : <span />}
            <span className="text-gray-500">{t.sales.leads.pageOf.replace('{page}', String(page)).replace('{pages}', String(pages))}</span>
            {page < pages ? <Link rel="next" href={href({ page: page + 1 })} data-testid="sales-accounts-next" className="text-blue-600 hover:underline">{t.sales.leads.next}</Link> : <span />}
          </nav>
        )}
      </Card>
    </div>
  );
}
