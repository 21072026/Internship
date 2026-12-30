import { getServerSession } from 'next-auth';
import { notFound } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { MentorBoard } from '@/components/board/MentorBoard';
import { salesTeamReadAllowed } from '@/lib/salesBook';
import { actorFromSession, can, dispatcherMay } from '@/lib/authz';
import { tenantWhere } from '@/lib/tenantFilter';
import { AssignedToYouCard } from '@/components/sales/AssignedToYouCard';
import { NewSalesLeadButton } from '@/components/sales/NewSalesLeadButton';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { salesLeadCreateAvailable } from '@/lib/salesLeadCreate';
import { getServerDictionary } from '@/i18n/server';

// The rep's board (#2580): the mentor board over the viewer's own sales book
// (GET /api/mentorship?surface=sales, src/lib/salesBookRule.ts — an ADMIN's too;
// the dispatcher's is the tenant's), whose moves only the owner may write — a
// card opens the sales lead page, which reads the same rule.
//
// The team view ("Team", `?view=team`) reads the org's book read-only
// (GET /api/sales/team-book) and is offered only to a viewer the team read
// allows. Who may move which card is decided here, on the server, from the
// same facts the write routes check: the owner always; the dispatcher (not
// under impersonation) and an admin with relation.write any card of the org.
export default async function SalesBoardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) notFound();
  const [teamRead, actor, tenant, capabilities] = await Promise.all([
    salesTeamReadAllowed(session),
    actorFromSession(session),
    tenantWhere(session),
    shellCapabilities(session.user.orgId),
  ]);
  // "New lead" here too (#3976), under the same gate as the sales home and the accounts list.
  const canCreateLead = await salesLeadCreateAvailable(session.user.orgId, capabilities);
  const { t } = await getServerDictionary();
  const writeAll =
    !!actor &&
    (dispatcherMay(actor, 'relation.write', session.user.orgId ?? null) || (await can(actor, 'relation.write', undefined, session)));
  return (
    <>
      {/* New on the rep's list (#3874): one line above the columns, each name a link. */}
      <AssignedToYouCard viewerId={session.user.id} tenant={tenant} impersonating={!!session.user.impersonatorId} variant="strip" />
      <MentorBoard
        detailBase="/sales/leads"
        handoff
        surface="sales"
        viewer={{ id: session.user.id, writeAll, teamRead }}
        // "New lead" beside "What do the icons mean?" (#4048), not on a row of its own.
        headerActions={canCreateLead ? <span data-testid="sales-board-actions"><NewSalesLeadButton /></span> : undefined}
        emptyAction={canCreateLead ? { label: t.sales.newLead.button, href: '/sales/board?new=lead' } : undefined}
      />
    </>
  );
}
