import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { tenantWhere } from '@/lib/tenantFilter';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { accountOwnerView } from '@/lib/accountOwnerAccess';
import { accountNotesFor } from '@/lib/accountNotes';
import { loadCompanyDetail } from '@/lib/companyDetail';
import { salesTeamReadAllowed } from '@/lib/salesBook';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { getServerDictionary } from '@/i18n/server';
import { CompanyDetailView } from '@/components/CompanyDetailView';

// The rep's view of one account (#2580) — the #2560 account page, read with the
// rep's owner scope and drawn without the ADMIN editors.
//
// Why a sales-side page and not /admin/companies/[id] opened to MENTOR: that
// page sits in the admin shell, whose every other link is an admin screen, and
// renders the external-id editor, which writes through an ADMIN-only route.
// Here the SAME loader (src/lib/companyDetail.ts) runs with `ownerId`, so:
//   - an account the rep neither looks after nor has a record at is a 404 — the same
//     answer as another tenant's id or an id that does not exist;
//   - the funnel and interaction lists hold the rep's own records only;
//   - the ADMIN-only columns (VAT id, contact name, contact phone) are stripped
//     by src/lib/companyVisibility.ts exactly as on GET /api/companies/[id] —
//     except the contacts of an account whose contacts they may edit (#4273).
//
// The team read (src/lib/salesBookRule.ts — an admin, the dispatcher, a rep
// while the org's `salesTeamBookForReps` is on) widens only the READ: any
// account of the org opens, with all its records, and the page renders no
// ADMIN editor either way (`showAdminEditors={false}`; the dispatcher may name
// the account's owner); the records open the sales
// lead page, which is read-only unless the viewer may work them. With the team
// read off, the account still opens only through the rep's own records or
// because they look after it (#4162).
// No loading.tsx above this page, so notFound() is a real HTTP 404.
export default async function SalesAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session) notFound();
  const capabilities = await shellCapabilities(session.user.orgId);
  // A second door behind the layout's: this page is the rep's view only.
  if (!hasSalesSurface(session.user.role, capabilities) || !capabilities.includes('companies')) notFound();

  const tenant = await tenantWhere(session);
  const data = await loadCompanyDetail({
    session,
    id,
    tenant,
    headers: await headers(),
    ownerId: (await salesTeamReadAllowed(session)) ? undefined : session.user.id,
  });
  if (!data) notFound();

  const { locale, t } = await getServerDictionary();
  const accountNotes = await accountNotesFor(session, id);
  const stages = await resolvePipelineStages(session.user.orgId, locale);
  return (
    <CompanyDetailView
      data={data}
      role={session.user.role}
      t={t}
      locale={locale}
      stages={stages}
      backHref="/sales/accounts"
      backLabel={t.sales.accounts.back}
      personHref={(r) => `/sales/leads/${r.id}`}
      showAdminEditors={false}
      accountOwner={await accountOwnerView(session, id)}
      accountNotes={accountNotes}
      contactsEditable={accountNotes?.canWrite}
    />
  );
}
