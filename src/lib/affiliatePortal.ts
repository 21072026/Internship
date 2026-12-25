// The partner portal's page-side gate (docs/affiliate-module.md, #3117).
//
// The API has affiliatePartnerGate() (src/lib/affiliateContract.ts); the pages
// under /affiliate ask the same questions here, from the session only: which
// partner is this account, and has it accepted the current contract? The layout
// already admits only an account with a linked partner record (any role, #4015)
// or an AFFILIATE, inside a vertical with the module.
//
// Every portal page except the contract page and the help page (#4242, static text)
// calls `requirePortalPartner()`,
// which sends a partner who has not accepted the current contract to
// /affiliate/contract. A page is a convenience, never the check: the API refuses
// the same partner with 409 `contract_not_accepted`.

import 'server-only';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { contractState, linkedPartner, type GatedPartner } from '@/lib/affiliateContract';
import type { ContractState } from '@/lib/affiliateContractRule';

export const CONTRACT_PATH = '/affiliate/contract';

export interface PortalPartner {
  partner: GatedPartner;
  contract: ContractState;
  impersonating: boolean;
}

/** The signed-in partner and its contract state; null for an account without a partner record. */
export async function portalPartner(): Promise<PortalPartner | null> {
  const session = await getServerSession(authOptions);
  if (!session || !session.user.orgId) return null;
  // Any role with a linked partner record (#4015); the layout admitted it already.
  const partner = await linkedPartner(session.user.id, session.user.orgId);
  if (!partner) return null;
  return { partner, contract: await contractState(partner.orgId, partner.id), impersonating: Boolean(session.user.impersonatorId) };
}

/** As `portalPartner()`, and on to the contract page while the current version is not accepted. */
export async function requirePortalPartner(): Promise<PortalPartner | null> {
  const portal = await portalPartner();
  if (portal?.contract.mustAccept) redirect(CONTRACT_PATH);
  return portal;
}

/**
 * Whether a non-AFFILIATE account's shell offers the way into the partner portal
 * (#4015): it accepted a partner invitation, so a partner record is linked to it.
 */
export async function offersPartnerPortal(user: { id: string; role?: string | null; orgId?: string | null }): Promise<boolean> {
  if (user.role === 'AFFILIATE' || !user.orgId) return false;
  return (await linkedPartner(user.id, user.orgId)) !== null;
}
