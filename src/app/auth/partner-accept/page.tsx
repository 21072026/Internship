import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { partnerOfInvitation } from '@/lib/affiliateInvite';
import PartnerAcceptClient from './PartnerAcceptClient';

// The partner invitation of an address that has an account here already (#4015,
// docs/affiliate-module.md § The partner's account). The invitee signs in with
// that account and accepts; the server links the partner record to it
// (POST /api/invite/partner-accept), which checks again that the account is the
// one the invitation was sent to. Signed out → the sign-in page, back here after.
export default async function PartnerAcceptPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const session = await getServerSession(authOptions);
  if (!session) {
    const back = `/auth/partner-accept${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    redirect(`/auth/signin?callbackUrl=${encodeURIComponent(back)}`);
  }
  const partner = token ? await partnerOfInvitation(token) : null;
  return (
    <PartnerAcceptClient
      token={partner ? token ?? null : null}
      partnerName={partner?.displayName ?? null}
      signedInAs={session.user.email ?? ''}
    />
  );
}
